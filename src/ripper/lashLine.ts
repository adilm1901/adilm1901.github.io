/**
 * Finds the lash lines (the edge of each upper and lower eyelid) on a ripped head.
 *
 * The game rigs the upper eyelid's skin to b__X_UpLid__, the lower's to b__X_LoLid__. Those vertices lie in
 * rows across the eye; the lash line is the front edge of the lid margin (see
 * `side` below for how it's picked).
 *
 * Each point keeps what a lash needs to behave like part of the lid in game:
 * its rest position (lashes are exported on the unmorphed head; bones and
 * displacement maps then shape them per Sim, as for any CC), its bone weights
 * (so lashes blink), its displacement-map UV and tag (so sculpts move them).
 */
import { fnv32 } from './bytes';
import type { Geom } from './formats';

type V3 = [number, number, number];

/** One spot on the skin, with everything a lash rooted there needs in game. */
export interface SkinPoint {
  /** Position on this Sim's head (what the painter shows). */
  p: V3;
  /** Position on the unmorphed head (what gets exported). */
  rest: V3;
  /** Displacement-map UV (GEOM uv set 1). */
  uv1: [number, number];
  /** GEOM vertex tag. */
  tag: number;
  /** Bone hash → weight, up to 4. */
  bones: [number, number][];
  /** How far this Sim's blend shapes move this spot (missing in older files). */
  blend?: V3;
}

export interface LashPoint extends SkinPoint {
  /** Outward surface normal there. */
  n: V3;
  /**
   * The lid's skin away from the eye (above an upper lid, below a lower one),
   * 1 mm apart (LID_STEP), for raised rows of lashes. Missing in files saved before rows existed.
   */
  up?: SkinPoint[];
}

/** Spacing and number of the skin samples beyond the lash line (metres). */
export const LID_STEP = 0.001;
const LID_STEPS = 6;

const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const madd = (a: V3, b: V3, k: number): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const norm = (a: V3): V3 => madd([0, 0, 0], a, 1 / (Math.hypot(...a) || 1));

/**
 * Axes at a spot on the lid whose edge runs along `edge`: along the lid,
 * out of the face, and up. The lid's own slope is ignored on purpose: near the
 * outer corner it runs down and back, and a frame tilted with it would make
 * lashes droop instead of fanning out.
 */
export function lidFrame(edge: V3): { T: V3; F: V3; up: V3 } {
  const T = norm([edge[0], 0, edge[2]]);
  const F: V3 = T[0] > 0 ? [-T[2], 0, T[0]] : [T[2], 0, -T[0]];
  return { T, F, up: [0, 1, 0] };
}

/** One pair of lids: the lash line on each eye. */
export interface LidLines {
  /** Sim's left eye (b__L_ bones), inner corner first. */
  left: LashPoint[];
  right: LashPoint[];
  /**
   * The head's own points along each lash line, unsampled: lash sheets are
   * pinned to these exactly. Missing in older files.
   */
  anchors?: { left: Anchor[]; right: Anchor[] };
}

/** The upper lash lines, plus everything else lashes need from the head. */
export interface LashLine extends LidLines {
  /** Lashes export for this gender (teen to elder), like most CC lashes. */
  gender?: 'female' | 'male';
  /** The lower lash lines. Missing in older files. */
  lower?: LidLines;
  /**
   * Head points around the eyes on the unmorphed head and how far this Sim's
   * blend shapes move each (flat xyz lists). The game moves accessories by
   * the nearest of these (see lashes/lashFollow.ts). Missing in older files.
   */
  skin?: { rest: number[]; blend: number[] };
}

/** A head vertex on the lash line. */
export interface Anchor extends LashPoint {
  /** Where it is along the line, as for lashes: 0 = inner corner, 1 = outer. */
  t: number;
}

/** One head mesh: as morphed (`geom`), as it started (`rest`), and what blend shapes alone added (`blend`). */
export interface HeadMesh {
  geom: Geom;
  rest: Float32Array;
  normals: Float32Array;
  blend?: Float32Array;
}

/** How far around the eyes to keep head points: beyond the longest lash's nearest skin. */
const SKIN_REACH = 0.045;

const BONE = (n: string) => fnv32(n) >>> 0;
const LIDS = {
  left: { up: BONE('b__L_UpLid__'), lo: BONE('b__L_LoLid__') },
  right: { up: BONE('b__R_UpLid__'), lo: BONE('b__R_LoLid__') },
};

function weightOf(g: Geom, v: number, hash: number): number {
  if (!g.boneIdx || !g.boneWeight) return 0;
  let w = 0;
  for (let k = 0; k < 4; k++) if (g.boneHashes[g.boneIdx[v * 4 + k]] >>> 0 === hash) w += g.boneWeight[v * 4 + k];
  return w;
}

/** Points along one lid edge, evenly spaced by length, inner corner first. */
const SAMPLES = 48;

export function findLashLine(geoms: HeadMesh[]): LashLine | null {
  for (const { geom: g, rest, normals, blend } of geoms) {
    const hashes = new Set(g.boneHashes.map((h) => h >>> 0));
    if (!hashes.has(LIDS.left.up) || !hashes.has(LIDS.right.up)) continue;

    // Weld by rest position: UV seams split vertices that are one point on the skin.
    const seen = new Set<string>();
    const unique: number[] = [];
    for (let v = 0; v < rest.length / 3; v++) {
      const k = `${rest[v * 3].toFixed(5)},${rest[v * 3 + 1].toFixed(5)},${rest[v * 3 + 2].toFixed(5)}`;
      if (!seen.has(k)) (seen.add(k), unique.push(v));
    }

    // Which skin points share a triangle edge (welded).
    const canon = new Map<string, number>();
    const at = (v: number): V3 => [rest[v * 3], rest[v * 3 + 1], rest[v * 3 + 2]];
    const key = (v: number) => at(v).map((x) => x.toFixed(5)).join();
    for (const v of unique) canon.set(key(v), v);
    const near = new Map<number, Set<number>>();
    for (let t = 0; t < g.indices.length; t += 3) {
      const tri = [0, 1, 2].map((k) => canon.get(key(g.indices[t + k]))!);
      for (const a of tri) for (const b of tri) if (a !== b) (near.get(a) ?? near.set(a, new Set()).get(a)!).add(b);
    }
    /**
     * The lid row stops one vertex short of each eye corner (the corner vertices
     * sit in other rows), so follow the mesh one edge further, straight on.
     */
    const extendToCorners = (edge: number[]): void => {
      const step = (from: number, prev: number): number | null => {
        const dir = norm(sub(at(from), at(prev)));
        let best: number | null = null;
        let bestCos = Math.cos((45 * Math.PI) / 180);
        for (const n of near.get(from) ?? []) {
          const cos = dot(dir, norm(sub(at(n), at(from))));
          if (cos > bestCos) [best, bestCos] = [n, cos];
        }
        return best;
      };
      const inner = step(edge[0], edge[1]);
      const outer = step(edge[edge.length - 1], edge[edge.length - 2]);
      if (inner !== null) edge.unshift(inner);
      if (outer !== null) edge.push(outer);
    };

    const side = (lid: { up: number; lo: number }, lower = false): { points: LashPoint[]; anchors: Anchor[] } => {
      // The upper lid's vertices lie in rows across the eye (rows of the head's
      // texture layout, shared by every teen-elder head). From the bottom: the
      // waterline's underside, then the front edge of the lid margin, where
      // real lashes root. So: group by UV v, take the second row from the bottom.
      // The lower lid mirrors this: second row from the top. Installed CC lower
      // lashes root on exactly those points (tools/lowerSurvey.ts).
      const [mine, theirs, order] = lower ? [lid.lo, lid.up, -1] : [lid.up, lid.lo, 1];
      const lidVerts = unique.filter((v) => {
        const w = weightOf(g, v, mine);
        return w > 0.15 && w >= weightOf(g, v, theirs);
      });
      lidVerts.sort((a, b) => (g.uvs[b * 2 + 1] - g.uvs[a * 2 + 1]) * order);
      const rows: number[][] = [];
      for (const v of lidVerts) {
        const row = rows[rows.length - 1];
        if (row && (g.uvs[row[0] * 2 + 1] - g.uvs[v * 2 + 1]) * order < 0.0006) row.push(v);
        else rows.push([v]);
      }
      const edge = rows.find((r, i) => i >= 1 && r.length >= 4);
      if (!edge) return { points: [], anchors: [] };
      // Inner corner first: |x| grows away from the nose on both eyes.
      edge.sort((a, b) => Math.abs(rest[a * 3]) - Math.abs(rest[b * 3]));
      extendToCorners(edge);
      return resample(g, edge, rest, normals, blend, lower ? -1 : 1);
    };
    const left = side(LIDS.left), right = side(LIDS.right);
    const line: LashLine = { left: left.points, right: right.points, anchors: { left: left.anchors, right: right.anchors } };
    if (!line.left.length || !line.right.length) continue;
    const lowL = side(LIDS.left, true), lowR = side(LIDS.right, true);
    if (lowL.points.length && lowR.points.length) line.lower = { left: lowL.points, right: lowR.points, anchors: { left: lowL.anchors, right: lowR.anchors } };
    if (blend) {
      const mids = [line.left, line.right].map((l) => l[l.length >> 1].rest);
      const kept = unique.filter((v) => mids.some((m) => Math.hypot(...sub(at(v), m)) < SKIN_REACH));
      line.skin = { rest: kept.flatMap(at), blend: kept.flatMap((v) => [...blend.subarray(v * 3, v * 3 + 3)]) };
    }
    return line;
  }
  return null;
}

/** The skin at a weighted mix of vertices (an edge or a triangle). */
function skinAt(g: Geom, rest: Float32Array, blend: Float32Array | undefined, verts: number[], w: number[]): SkinPoint {
  const mix = (arr: Float32Array, size: number) => Array.from({ length: size }, (_, k) => verts.reduce((s, v, i) => s + arr[v * size + k] * w[i], 0));
  const bones = new Map<number, number>();
  verts.forEach((v, i) => {
    for (let k = 0; k < 4; k++) {
      const bw = (g.boneWeight?.[v * 4 + k] ?? 0) * w[i];
      if (bw <= 0) continue;
      const hash = g.boneHashes[g.boneIdx![v * 4 + k]] >>> 0;
      bones.set(hash, (bones.get(hash) ?? 0) + bw);
    }
  });
  const nearest = verts[w.indexOf(Math.max(...w))];
  return {
    p: mix(g.positions, 3) as V3,
    rest: mix(rest, 3) as V3,
    uv1: g.uv1 ? (mix(g.uv1, 2) as [number, number]) : [0, 0],
    tag: g.tags?.[nearest] ?? 0,
    bones: [...bones].sort((a, b) => b[1] - a[1]).slice(0, 4),
    ...(blend ? { blend: mix(blend, 3) as V3 } : {}),
  };
}

/** Even spacing along the polyline through `verts` (and those points themselves), each with the lid skin beyond it (`dir`: 1 = above, -1 = below). */
function resample(g: Geom, verts: number[], rest: Float32Array, normals: Float32Array, blend: Float32Array | undefined, dir: 1 | -1): { points: LashPoint[]; anchors: Anchor[] } {
  const P = (v: number): V3 => [g.positions[v * 3], g.positions[v * 3 + 1], g.positions[v * 3 + 2]];
  const len = [0];
  for (let i = 1; i < verts.length; i++) len.push(len[i - 1] + Math.hypot(...sub(P(verts[i]), P(verts[i - 1]))));
  const total = len[len.length - 1];
  const out: LashPoint[] = [];
  for (let s = 0; s < SAMPLES; s++) {
    const d = (s / (SAMPLES - 1)) * total;
    let i = 1;
    while (i < len.length - 1 && len[i] < d) i++;
    const t = len[i] === len[i - 1] ? 0 : (d - len[i - 1]) / (len[i] - len[i - 1]);
    const a = verts[i - 1], b = verts[i];
    const n = norm([0, 1, 2].map((k) => normals[a * 3 + k] * (1 - t) + normals[b * 3 + k] * t) as V3);
    out.push({ ...skinAt(g, rest, blend, [a, b], [1 - t, t]), n });
  }
  climbLid(g, rest, out, blend, dir);
  const anchors = verts.map((v, i): Anchor => ({ ...skinAt(g, rest, blend, [v], [1]), n: [normals[v * 3], normals[v * 3 + 1], normals[v * 3 + 2]], t: total ? len[i] / total : 0 }));
  climbLid(g, rest, anchors, blend, dir);
  return { points: out, anchors };
}

/**
 * Finds the skin 1–6 mm above (or, on a lower lid, below) each lash-line point: rays fired back at the
 * unmorphed lid from in front. The same spot in the same triangle then gives
 * its place on this Sim's own head.
 */
function climbLid(g: Geom, rest: Float32Array, line: LashPoint[], blend: Float32Array | undefined, side: 1 | -1): void {
  const at = (v: number): V3 => [rest[v * 3], rest[v * 3 + 1], rest[v * 3 + 2]];
  const mid = line[line.length >> 1].rest;
  const tris: number[][] = [];
  for (let t = 0; t < g.indices.length; t += 3) {
    const tri = [g.indices[t], g.indices[t + 1], g.indices[t + 2]];
    if (tri.some((v) => Math.hypot(...sub(at(v), mid)) < 0.035)) tris.push(tri);
  }
  const REACH = 0.012;
  line.forEach((pt, i) => {
    const T = norm(sub(line[Math.min(line.length - 1, i + 1)].rest, line[Math.max(0, i - 1)].rest));
    const { F } = lidFrame(T);
    const up: V3 = [0, side, 0];
    pt.up = [];
    let last: SkinPoint = pt;
    for (let h = 1; h <= LID_STEPS; h++) {
      const expected = madd(last.rest, up, LID_STEP);
      const from = madd(expected, F, REACH);
      let found: { d: number; tri: number[]; w: number[] } | null = null;
      for (const tri of tris) {
        // Möller–Trumbore ray/triangle test along -F.
        const [A, B, C] = tri.map(at);
        const e1 = sub(B, A), e2 = sub(C, A), dir = madd([0, 0, 0], F, -1);
        const q = cross(dir, e2);
        const det = dot(e1, q);
        if (Math.abs(det) < 1e-14) continue;
        const s = sub(from, A);
        const u = dot(s, q) / det;
        const r = cross(s, e1);
        const v = dot(dir, r) / det;
        const d = dot(e2, r) / det;
        if (u < -1e-6 || v < -1e-6 || u + v > 1 + 1e-6 || d < 0 || d > REACH * 2) continue;
        if (!found || d < found.d) found = { d, tri, w: [1 - u - v, u, v] };
      }
      // A jump of over 3 mm in one step isn't the lid any more: carry on straight instead.
      last = found && Math.abs(found.d - REACH) < 0.003 ? skinAt(g, rest, blend, found.tri, found.w) : { ...last, rest: expected, p: madd(last.p, up, LID_STEP) };
      pt.up.push(last);
    }
  });
}
