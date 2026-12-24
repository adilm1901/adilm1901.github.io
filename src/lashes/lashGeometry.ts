/**
 * Lash clusters as geometry: plain arrays, shared by the 3D preview and the
 * Sims 4 mesh exporter, so what you place is exactly what gets exported.
 *
 * A cluster sits at a point on a lash line. Each strand is a ribbon
 * that leaves the lid going forward, curls upward, and tapers to a point.
 * Thickness adds width mostly at the base, fading to nothing at the tip, like
 * a real lash that's thick at the root.
 */
import { LID_STEP, lidFrame, type LashLine, type LashPoint, type LidLines, type SkinPoint } from '../ripper/lashLine';

export type LashPreset = 'single' | 'dual' | 'triple' | 'wispy';

interface Strand {
  /** Degrees sideways from the cluster's own angle. */
  spread: number;
  length: number;
  /** Where it roots along the lid, metres from the cluster's centre. */
  offset?: number;
  /** Width multiplier. */
  width?: number;
}

export const PRESETS: { id: LashPreset; name: string; strands: Strand[] }[] = [
  // From a lash-style chart: classic = one lash per base, hybrid/volume = fans from one base.
  { id: 'single', name: 'Single', strands: [{ spread: 0, length: 1 }] },
  { id: 'dual', name: 'Dual', strands: [{ spread: -7, length: 0.96 }, { spread: 7, length: 1 }] },
  { id: 'triple', name: 'Triple', strands: [{ spread: -12, length: 0.92 }, { spread: 0, length: 1 }, { spread: 12, length: 0.95 }] },
  // Wispy: long spikes with short, fine fillers between, along a 7 mm base (about 5 cover a lid).
  {
    id: 'wispy',
    name: 'Wispy',
    strands: [
      { offset: -0.0035, spread: -11, length: 0.5, width: 0.7 },
      { offset: -0.0027, spread: -3, length: 0.92 },
      { offset: -0.0019, spread: -9, length: 0.62, width: 0.7 },
      { offset: -0.0012, spread: 3, length: 0.55, width: 0.7 },
      { offset: -0.0004, spread: -2, length: 1.08 },
      { offset: 0.0002, spread: 5, length: 0.98, width: 0.85 },
      { offset: 0.0011, spread: -4, length: 0.58, width: 0.7 },
      { offset: 0.0019, spread: 9, length: 0.66, width: 0.7 },
      { offset: 0.0027, spread: 4, length: 0.95 },
      { offset: 0.0035, spread: 12, length: 0.52, width: 0.7 },
    ],
  },
];

/** A row of lashes: everything in it snaps to the same distance from the lash line. */
export interface LashRow {
  id: number;
  /** Which lid it's on (upper if not given). */
  lid?: 'lower';
  /** Millimetres from the lash line, away from the eye. */
  height: number;
  /** Curl of the row's sheet (a sheet has one curl; ribbons use each lash's own). */
  curl?: number;
}

export interface Lash {
  id: number;
  side: 'left' | 'right';
  /** 0 = inner corner, 1 = outer corner. */
  t: number;
  /** Which row it's in (LashRow id): sets its height. */
  row: number;
  preset: LashPreset;
  /** Length multiplier (1 = 9 mm). */
  length: number;
  /** Extra width at the base, 0..3 (1 = 0.6 mm). */
  thickness: number;
  /** Sideways angle in degrees: + leans towards the outer corner. */
  angle: number;
  /** How far the lash curls up, 0..1.5. */
  curl: number;
  color: string;
  /** Id of the mirrored copy placed with this one, if any. */
  twin?: number;
}

export const LASH_DEFAULTS: Omit<Lash, 'id' | 'side' | 't' | 'twin' | 'row'> = {
  preset: 'single',
  length: 1,
  thickness: 0.4,
  angle: 0,
  curl: 0.5,
  color: '#1a1414',
};

/** Sizes in game units (metres). */
export const BASE_LENGTH = 0.009;
// Wider than real lashes: Sims are viewed from far off, and CC lashes are drawn bold too.
const TIP_WIDTH = 0.00008;
const ROOT_WIDTH = 0.0004;
const THICK_EXTRA = 0.0006;
/** How fast the extra width fades towards the tip (1 = evenly; higher = more of it at the root). */
const THICK_FADE = 1.4;
const SEGMENTS = 6;
/** Cross-sections in a strand, and its vertices: two per cross-section, front and back. */
export const STRAND_RUNGS = SEGMENTS + 1;
export const STRAND_VERTS = STRAND_RUNGS * 4;

type V3 = [number, number, number];
const add = (a: V3, b: V3, k = 1): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const scale = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: V3): V3 => scale(a, 1 / (Math.hypot(...a) || 1));
const rad = (d: number) => (d * Math.PI) / 180;

/** The lash lines a row sits on, and which way is away from the eye: up (1) or down (-1). Null if this head has none. */
export function lidOf(line: LashLine, row: LashRow | undefined): { lines: LidLines; dir: 1 | -1 } | null {
  if (row?.lid !== 'lower') return { lines: line, dir: 1 };
  return line.lower ? { lines: line.lower, dir: -1 } : null;
}

/** The lid at one lash-line point, `mm` away from the line (`dir` from lidOf): on the skin, or straight up/down where there's none. */
export function lidPoint(points: LashPoint[], i: number, mm: number, rest: boolean, dir: 1 | -1 = 1): { at: V3; skin: SkinPoint } {
  const pt = points[i];
  const pos = (s: SkinPoint) => (rest ? s.rest : s.p);
  const rings: SkinPoint[] = [pt, ...(pt.up ?? [])];
  const f = (mm / 1000) / LID_STEP;
  if (f <= 0 || f >= rings.length - 1) {
    const end = f <= 0 ? pt : rings[rings.length - 1];
    const over = f <= 0 ? f : f - (rings.length - 1);
    return { at: add(pos(end), [0, dir, 0], over * LID_STEP), skin: end };
  }
  const k = Math.floor(f);
  return { at: add(scale(pos(rings[k]), 1 - (f - k)), pos(rings[k + 1]), f - k), skin: rings[Math.round(f)] };
}

/** One spot at t along the line and `mm` away from it, on the unmorphed (`rest`) or this Sim's head. */
export function linePoint(points: LashPoint[], t: number, mm: number, rest: boolean, dir: 1 | -1 = 1): { at: V3; along: V3; skin: SkinPoint } {
  const f = Math.min(1, Math.max(0, t)) * (points.length - 1);
  const i = Math.min(points.length - 2, Math.floor(f));
  const k = f - i;
  const a = lidPoint(points, i, mm, rest, dir), b = lidPoint(points, i + 1, mm, rest, dir);
  return { at: add(scale(a.at, 1 - k), b.at, k), along: norm(add(b.at, a.at, -1)), skin: k < 0.5 ? a.skin : b.skin };
}

export const lineLength = (points: LashPoint[]) => points.reduce((s, p, i) => (i ? s + Math.hypot(...add(p.rest, points[i - 1].rest, -1)) : 0), 0);

export interface LashMesh {
  positions: number[];
  normals: number[];
  /** Across the ribbon (the game's vertex format wants a tangent). */
  tangents: number[];
  /** u across the ribbon (0..1), v from root (0) to tip (1). */
  uvs: number[];
  /** Index of the colour each vertex uses (into the `colours` list). */
  colourIndex: number[];
  /** Skin each vertex takes its bones/uv1/tag from. */
  source: SkinPoint[];
  indices: number[];
  colours: string[];
}

export interface StrandShape {
  centre: V3[];
  dirs: V3[];
  side: V3;
  skin: SkinPoint;
  /** Ribbon width at each centre point. */
  widths: number[];
}

/** A lash's pitch in degrees, `u` of the way to its tip: leaves the lid tilted up, then curls further up. */
export const pitchAt = (curl: number, u: number) => 20 + curl * 70 * u * u;

/** A lash's width `u` of the way to its tip. */
export const widthAt = (u: number, thickness: number, scale = 1) => scale * (TIP_WIDTH + (ROOT_WIDTH - TIP_WIDTH) * (1 - u) + THICK_EXTRA * thickness * (1 - u) ** THICK_FADE);

/** Centre lines of a cluster's ribbons (upper lids only: ribbons have no lower lashes). */
export function strandsOf(line: LashLine, lash: Lash, rows: LashRow[], rest: boolean): StrandShape[] {
  const points = line[lash.side];
  const row = rows.find((r) => r.id === lash.row);
  if (points.length < 2 || row?.lid === 'lower') return [];
  const mm = row?.height ?? 0;
  const { strands } = PRESETS.find((p) => p.id === lash.preset)!;
  // Wide clusters keep their whole base on the lid: near a corner they stop short instead of piling up.
  const total = lineLength(points);
  const half = Math.max(...strands.map((s) => Math.abs(s.offset ?? 0))) / total;
  const mid = Math.min(1 - half, Math.max(half, lash.t));
  return strands.map((strand) => {
    const { at, along, skin } = linePoint(points, mid + (strand.offset ?? 0) / total, mm, rest);
    const { T, F, up } = lidFrame(along);
    const yaw = rad(lash.angle + strand.spread);
    // Lean the strand sideways (towards the outer corner) within the lid's front plane.
    const fwd = norm(add(scale(F, Math.cos(yaw)), T, Math.sin(yaw)));
    const side = norm(cross(up, fwd));
    const len = BASE_LENGTH * lash.length * strand.length;
    // Leaves the lid tilted up, then curls further up towards the tip.
    const centre: V3[] = [];
    const dirs: V3[] = [];
    const widths: number[] = [];
    let p = at;
    for (let s = 0; s <= SEGMENTS; s++) {
      const u = s / SEGMENTS;
      const pitch = rad(pitchAt(lash.curl, u));
      const d = norm(add(scale(fwd, Math.cos(pitch)), up, Math.sin(pitch)));
      centre.push(p);
      dirs.push(d);
      widths.push(widthAt(u, lash.thickness, strand.width));
      p = add(p, d, len / SEGMENTS);
    }
    return { centre, dirs, side, skin, widths };
  });
}

/**
 * Build every lash. `rest` = on the unmorphed head (for export) or this Sim's
 * head (for the preview). Ribbons are emitted twice, once per facing, so they
 * show from both sides even where the game culls back faces.
 */
export function buildLashes(line: LashLine, lashes: Lash[], rows: LashRow[], rest: boolean): LashMesh {
  const out: LashMesh = { positions: [], normals: [], tangents: [], uvs: [], colourIndex: [], source: [], indices: [], colours: [] };
  for (const lash of lashes) {
    let ci = out.colours.indexOf(lash.color);
    if (ci < 0) ci = out.colours.push(lash.color) - 1;
    for (const { centre, dirs, side, skin, widths } of strandsOf(line, lash, rows, rest)) {
      const first = out.positions.length / 3;
      for (let s = 0; s <= SEGMENTS; s++) {
        const u = s / SEGMENTS;
        const n = norm(cross(dirs[s], side));
        for (const e of [-1, 1]) {
          out.positions.push(...add(centre[s], side, (e * widths[s]) / 2));
          out.normals.push(...n);
          out.tangents.push(...side);
          out.uvs.push(e < 0 ? 0 : 1, u);
          out.colourIndex.push(ci);
          out.source.push(skin);
        }
      }
      // Two-sided: the same vertices again with flipped normals, wound the other way.
      const back = out.positions.length / 3;
      for (let k = first; k < back; k++) {
        out.positions.push(out.positions[k * 3], out.positions[k * 3 + 1], out.positions[k * 3 + 2]);
        out.normals.push(-out.normals[k * 3], -out.normals[k * 3 + 1], -out.normals[k * 3 + 2]);
        out.tangents.push(out.tangents[k * 3], out.tangents[k * 3 + 1], out.tangents[k * 3 + 2]);
        out.uvs.push(out.uvs[k * 2], out.uvs[k * 2 + 1]);
        out.colourIndex.push(ci);
        out.source.push(out.source[k]);
      }
      for (let s = 0; s < SEGMENTS; s++) {
        const a = first + s * 2, b = a + 1, c = a + 2, d = a + 3;
        out.indices.push(a, c, b, b, c, d);
        const o = back - first;
        out.indices.push(a + o, b + o, c + o, b + o, d + o, c + o);
      }
    }
  }
  return out;
}
