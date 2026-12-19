/**
 * Finds the upper lash line (the edge of each upper eyelid) on a ripped head.
 *
 * The game rigs the upper eyelid's skin to b__X_UpLid__. Those vertices lie in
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

export interface LashPoint {
  /** Position on this Sim's head (what the painter shows). */
  p: [number, number, number];
  /** Outward surface normal there. */
  n: [number, number, number];
  /** Position on the unmorphed head (what gets exported). */
  rest: [number, number, number];
  /** Displacement-map UV (GEOM uv set 1). */
  uv1: [number, number];
  /** GEOM vertex tag. */
  tag: number;
  /** Bone hash → weight, up to 4. */
  bones: [number, number][];
}

export interface LashLine {
  /** Lashes export for this gender (teen to elder), like most CC lashes. */
  gender?: 'female' | 'male';
  /** Sim's left eye (b__L_ bones), inner corner first. */
  left: LashPoint[];
  right: LashPoint[];
}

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

export function findLashLine(geoms: { geom: Geom; rest: Float32Array; normals: Float32Array }[]): LashLine | null {
  for (const { geom: g, rest, normals } of geoms) {
    const hashes = new Set(g.boneHashes.map((h) => h >>> 0));
    if (!hashes.has(LIDS.left.up) || !hashes.has(LIDS.right.up)) continue;

    // Weld by rest position: UV seams split vertices that are one point on the skin.
    const seen = new Set<string>();
    const unique: number[] = [];
    for (let v = 0; v < rest.length / 3; v++) {
      const k = `${rest[v * 3].toFixed(5)},${rest[v * 3 + 1].toFixed(5)},${rest[v * 3 + 2].toFixed(5)}`;
      if (!seen.has(k)) (seen.add(k), unique.push(v));
    }

    const side = (lid: { up: number; lo: number }): LashPoint[] => {
      // The upper lid's vertices lie in rows across the eye (rows of the head's
      // texture layout, shared by every teen-elder head). From the bottom: the
      // waterline's underside, then the front edge of the lid margin, where
      // real lashes root. So: group by UV v, take the second row from the bottom.
      const lidVerts = unique.filter((v) => {
        const up = weightOf(g, v, lid.up);
        return up > 0.15 && up >= weightOf(g, v, lid.lo);
      });
      lidVerts.sort((a, b) => g.uvs[b * 2 + 1] - g.uvs[a * 2 + 1]);
      const rows: number[][] = [];
      for (const v of lidVerts) {
        const row = rows[rows.length - 1];
        if (row && g.uvs[row[0] * 2 + 1] - g.uvs[v * 2 + 1] < 0.0006) row.push(v);
        else rows.push([v]);
      }
      const edge = rows.find((r, i) => i >= 1 && r.length >= 4);
      if (!edge) return [];
      // Inner corner first: |x| grows away from the nose on both eyes.
      edge.sort((a, b) => Math.abs(rest[a * 3]) - Math.abs(rest[b * 3]));
      return resample(g, edge, rest, normals);
    };
    const line = { left: side(LIDS.left), right: side(LIDS.right) };
    if (line.left.length && line.right.length) return line;
  }
  return null;
}

/** Even spacing along the polyline through `verts`, carrying the nearest vertex's rig data. */
function resample(g: Geom, verts: number[], rest: Float32Array, normals: Float32Array): LashPoint[] {
  const P = (v: number) => [g.positions[v * 3], g.positions[v * 3 + 1], g.positions[v * 3 + 2]];
  const len = [0];
  for (let i = 1; i < verts.length; i++) {
    const a = P(verts[i - 1]), b = P(verts[i]);
    len.push(len[i - 1] + Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]));
  }
  const total = len[len.length - 1];
  const out: LashPoint[] = [];
  for (let s = 0; s < SAMPLES; s++) {
    const d = (s / (SAMPLES - 1)) * total;
    let i = 1;
    while (i < len.length - 1 && len[i] < d) i++;
    const t = len[i] === len[i - 1] ? 0 : (d - len[i - 1]) / (len[i] - len[i - 1]);
    const a = verts[i - 1], b = verts[i];
    const lerp3 = (arr: Float32Array): [number, number, number] => [0, 1, 2].map((k) => arr[a * 3 + k] * (1 - t) + arr[b * 3 + k] * t) as [number, number, number];
    const near = t < 0.5 ? a : b;
    const n = lerp3(normals);
    const nl = Math.hypot(...n) || 1;
    const bones: [number, number][] = [];
    for (let k = 0; k < 4; k++) {
      const w = g.boneWeight?.[near * 4 + k] ?? 0;
      if (w > 0) bones.push([g.boneHashes[g.boneIdx![near * 4 + k]] >>> 0, w]);
    }
    out.push({
      p: lerp3(g.positions),
      n: [n[0] / nl, n[1] / nl, n[2] / nl],
      rest: lerp3(rest),
      uv1: g.uv1 ? [g.uv1[near * 2], g.uv1[near * 2 + 1]] : [0, 0],
      tag: g.tags?.[near] ?? 0,
      bones,
    });
  }
  return out;
}
