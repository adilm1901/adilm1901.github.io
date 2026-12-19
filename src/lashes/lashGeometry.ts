/**
 * Lash clusters as geometry: plain arrays, shared by the 3D preview and the
 * Sims 4 mesh exporter, so what you place is exactly what gets exported.
 *
 * A cluster sits at a point on the upper lash line. Each strand is a ribbon
 * that leaves the lid going forward, curls upward, and tapers to a point.
 * Thickness adds width mostly at the base: the extra width fades out as
 * (1 - s)² along the strand, like a real lash that's thick at the root.
 */
import type { LashLine, LashPoint } from '../ripper/lashLine';

export type LashPreset = 'single' | 'dual' | 'triple';

export const PRESETS: { id: LashPreset; name: string; strands: { spread: number; length: number }[] }[] = [
  // From a lash-style chart: classic = one lash per base, hybrid/volume = fans from one base.
  { id: 'single', name: 'Single', strands: [{ spread: 0, length: 1 }] },
  { id: 'dual', name: 'Dual', strands: [{ spread: -7, length: 0.96 }, { spread: 7, length: 1 }] },
  { id: 'triple', name: 'Triple', strands: [{ spread: -12, length: 0.92 }, { spread: 0, length: 1 }, { spread: 12, length: 0.95 }] },
];

export interface Lash {
  id: number;
  side: 'left' | 'right';
  /** 0 = inner corner, 1 = outer corner. */
  t: number;
  /** Up/down off the lash line, -1..1 (±1.5 mm). */
  lift: number;
  preset: LashPreset;
  /** Length multiplier, 0.4..2 (1 ≈ 9 mm). */
  length: number;
  /** 0..1: extra width at the base. */
  thickness: number;
  /** Sideways angle in degrees: + leans towards the outer corner. */
  angle: number;
  /** 0..1: how far the lash curls up. */
  curl: number;
  color: string;
  /** Id of the mirrored copy placed with this one, if any. */
  twin?: number;
}

export const LASH_DEFAULTS: Omit<Lash, 'id' | 'side' | 't' | 'twin'> = {
  lift: 0,
  preset: 'single',
  length: 1,
  thickness: 0.4,
  angle: 0,
  curl: 0.5,
  color: '#1a1414',
};

/** Sizes in game units (metres). */
const BASE_LENGTH = 0.009;
// Wider than real lashes: Sims are viewed from far off, and CC lashes are drawn bold too.
const TIP_WIDTH = 0.00008;
const ROOT_WIDTH = 0.0004;
const THICK_EXTRA = 0.0012;
const LIFT_RANGE = 0.0015;
const SEGMENTS = 6;

type V3 = [number, number, number];
const add = (a: V3, b: V3, k = 1): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const scale = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: V3): V3 => scale(a, 1 / (Math.hypot(...a) || 1));
const rad = (d: number) => (d * Math.PI) / 180;

/** One point of the lash line at t (interpolated), in `rest` or live (`p`) space. */
export function linePoint(points: LashPoint[], t: number, rest: boolean): { at: V3; along: V3; src: number } {
  const f = Math.min(1, Math.max(0, t)) * (points.length - 1);
  const i = Math.min(points.length - 2, Math.floor(f));
  const k = f - i;
  const P = (j: number) => (rest ? points[j].rest : points[j].p);
  const at = add(scale(P(i), 1 - k), P(i + 1), k);
  const along = norm(add(P(i + 1), P(i), -1));
  return { at, along, src: k < 0.5 ? i : i + 1 };
}

export interface LashMesh {
  positions: number[];
  normals: number[];
  /** Across the ribbon (the game's vertex format wants a tangent). */
  tangents: number[];
  /** u across the ribbon (0..1), v from root (0) to tip (1). */
  uvs: number[];
  /** Index of the colour each vertex uses (into the `colours` list). */
  colourIndex: number[];
  /** Lash-line point each vertex takes its bones/uv1/tag from. */
  source: { side: 'left' | 'right'; point: number }[];
  indices: number[];
  colours: string[];
}

/**
 * Build every lash. `rest` = on the unmorphed head (for export) or this Sim's
 * head (for the preview). Ribbons are emitted twice, once per facing, so they
 * show from both sides even where the game culls back faces.
 */
export function buildLashes(line: LashLine, lashes: Lash[], rest: boolean): LashMesh {
  const out: LashMesh = { positions: [], normals: [], tangents: [], uvs: [], colourIndex: [], source: [], indices: [], colours: [] };
  for (const lash of lashes) {
    const points = line[lash.side];
    if (points.length < 2) continue;
    let ci = out.colours.indexOf(lash.color);
    if (ci < 0) ci = out.colours.push(lash.color) - 1;
    const { at, along, src } = linePoint(points, lash.t, rest);
    // Frame: T along the lid (towards the outer corner), F forward, U up, all at right angles.
    const T = along;
    const F = norm(add([0, 0, 1], T, -dot([0, 0, 1], T)));
    const U = norm(cross(T, F));
    const up = dot(U, [0, 1, 0]) < 0 ? scale(U, -1) : U;
    const base = add(at, up, lash.lift * LIFT_RANGE);
    const preset = PRESETS.find((p) => p.id === lash.preset)!;
    for (const strand of preset.strands) {
      const yaw = rad(lash.angle + strand.spread);
      // Lean the strand sideways (towards the outer corner) within the lid's front plane.
      const fwd = norm(add(scale(F, Math.cos(yaw)), T, Math.sin(yaw)));
      const side = norm(cross(up, fwd));
      const len = BASE_LENGTH * lash.length * strand.length;
      // Centre line: leaves the lid tilted up, then curls further up (by up to ~70° more at the tip).
      const centre: V3[] = [];
      const dirs: V3[] = [];
      let p = base;
      for (let s = 0; s <= SEGMENTS; s++) {
        const u = s / SEGMENTS;
        const pitch = rad(20 + lash.curl * 70 * u * u);
        const d = norm(add(scale(fwd, Math.cos(pitch)), up, Math.sin(pitch)));
        centre.push(p);
        dirs.push(d);
        p = add(p, d, len / SEGMENTS);
      }
      const first = out.positions.length / 3;
      for (let s = 0; s <= SEGMENTS; s++) {
        const u = s / SEGMENTS;
        const w = TIP_WIDTH + (ROOT_WIDTH - TIP_WIDTH) * (1 - u) + THICK_EXTRA * lash.thickness * (1 - u) ** 2;
        const n = norm(cross(dirs[s], side));
        for (const e of [-1, 1]) {
          out.positions.push(...add(centre[s], side, (e * w) / 2));
          out.normals.push(...n);
          out.tangents.push(...side);
          out.uvs.push(e < 0 ? 0 : 1, u);
          out.colourIndex.push(ci);
          out.source.push({ side: lash.side, point: src });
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
