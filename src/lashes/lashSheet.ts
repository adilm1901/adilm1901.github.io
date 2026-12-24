/**
 * Lashes as painted sheets, the way working CC lashes are built (checked on
 * installed sets with tools/lashAnatomy.ts and tools/sheetFeasibility.ts).
 *
 * Each row of lashes on each eye is one curved sheet. The lashes themselves
 * are painted on its texture. WHY: the game reshapes an accessory point by
 * point, following whichever head point is nearest. Separate lashes drift
 * apart; on a sheet they are all on one surface, so they bend together.
 *
 *  - The sheet's bottom edge sits exactly on the head's own lash-line points,
 *    so there is no doubt which point is nearest: the lid's.
 *  - Up the sheet the "follow the face" strength fades to nothing (followAt),
 *    so the brow or nose can't drag the tips.
 *  - A sheet is a surface you can unroll: x = along the lid, s = distance from
 *    the lid. Lashes are placed in 3D as usual, then drawn at the matching (x, s).
 *
 * Lower lashes are the same sheet flipped: CC ones root on the lower lid's
 * matching points and also start nearly level, then bend away from the eye
 * (tools/lowerSurvey.ts).
 *
 * Every sheet has its own patch of the texture, so rows and eyes can differ.
 * If both eyes match, they share one patch, which doubles its sharpness.
 *
 * The preview uses the same sheets, moved the way the game will move them.
 */
import { lidFrame, type Anchor, type LashLine, type LidLines, type SkinPoint } from '../ripper/lashLine';
import type { Img } from '../ripper/textures';
import type { GameMesh } from './lashExport';
import { nearestMove, TYPICAL } from './lashFollow';
import { BASE_LENGTH, lidOf, lidPoint, lineLength, pitchAt, PRESETS, widthAt, type Lash, type LashRow } from './lashGeometry';

/** The glasses region of a 2048×4096 CAS texture, in pixels, and its place in the whole texture. */
const REGION_W = 512, REGION_H = 256;
const REGION_U = 1 / 2, REGION_V = 1 / 16, REGION_DU = 1 / 4, REGION_DV = 1 / 16;
/** Empty pixels around each patch, so neighbours don't bleed in when the texture is shrunk. */
const GUTTER = 4;
/** Points up the sheet, root to tip. More would show every jump between neighbouring head points as a kink. */
export const RUNGS = 6;
/**
 * Lashes leave the lid this many degrees flatter than they'd curl otherwise,
 * then catch up by the tip. Without it, puffy lids cover them just above the
 * root (tools/sheetBuried.ts).
 */
const ROOT_FLATTER = 30;
/** Lower lids don't cover their lashes, so those start steeper instead, to point about 40° down as on CC sets. */
const LOWER_FLATTER = -20;
/** How much a Sim's eye sliders typically shrink lashes, for Sims uploaded before it could be measured. */
const TYPICAL_SCALE = 0.91;
/** Thinnest line worth painting (metres): thinner ones vanish between pixels. */
const MIN_WIDTH = 0.00013;
/** The sheet carries on this far past the longest lash (metres). */
const MARGIN = 0.0006;
const FAN_STEP = 6, FAN_MAX = 78;
const STRAND_POINTS = 14;

type V3 = [number, number, number];
const add = (a: V3, b: V3, k = 1): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const mix = (a: V3, b: V3, k: number): V3 => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a: V3) => Math.hypot(a[0], a[1], a[2]);
const norm = (a: V3): V3 => {
  const l = len(a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const rad = (d: number) => (d * Math.PI) / 180;

/** One lash hair on its unrolled sheet. */
interface Hair {
  lash: Lash;
  /** Column position (fractional) and distance from the lid (metres), root to tip. */
  path: { x: number; s: number }[];
  widths: number[];
}

interface Sheet {
  side: 'left' | 'right';
  row: number;
  /** Per column: its spot on the lid, and how far its points reach. */
  skin: SkinPoint[];
  reach: number[];
  /** Points on the unmorphed head, `RUNGS` per column, root first (what's exported). */
  rest: V3[];
  /** The same points where the game puts them on this Sim (what's shown). */
  shown: V3[];
  /** Texture spot per point, 0..1 across the region. */
  uv: [number, number][];
  hairs: Hair[];
  /** Millimetre-true sizes for painting: width of each column gap at the lid and at the tip, and the patch's height. */
  gap: [number, number][];
  tall: number;
}

export interface BuiltSheets {
  sheets: Sheet[];
  /** The painted region (512×256). */
  image: Img;
}

/**
 * Follow strength, root (1) to tip (0). It drops quickly, because the higher a
 * point is, the less its nearest head point has to do with the lid. Tested on
 * ten Sims (tools/sheetKinks.ts): this bends lashes by about 8°, against 32-49°
 * with the slower fade CC uses.
 */
const followAt = (u: number) => (1 - u) ** 2;

/** Lash-line points to pin to. Older files don't have the head's own points: use every fourth sample. */
function anchorsOf(line: LidLines, side: 'left' | 'right'): Anchor[] {
  const own = line.anchors?.[side];
  if (own && own.length > 1) return own;
  const pts = line[side], last = pts.length - 1;
  return Array.from({ length: 12 }, (_, i) => Math.round((i / 11) * last)).map((i) => ({ ...pts[i], t: i / last }));
}

/** How much this Sim's eye sliders resize whatever is attached to the lid. */
function lidScale(line: LidLines, side: 'left' | 'right'): number {
  const pts = line[side];
  if (!pts[0]?.blend) return TYPICAL_SCALE;
  const run = (at: (i: number) => V3) => pts.reduce((sum, _, i) => (i ? sum + len(add(at(i), at(i - 1), -1)) : 0), 0);
  const k = run((i) => pts[i].p) / (run((i) => add(pts[i].rest, pts[i].blend!)) || 1);
  return Math.min(1.4, Math.max(0.6, k));
}

function buildSheet(line: LashLine, side: 'left' | 'right', row: LashRow, lashes: Lash[]): Sheet {
  const { lines, dir: away } = lidOf(line, row)!;
  const anchors = anchorsOf(lines, side), cols = anchors.length;
  const roots = anchors.map((_, i) => lidPoint(anchors, i, row.height, true, away));
  const shownRoots = anchors.map((_, i) => lidPoint(anchors, i, row.height, false, away).at);
  const frames = roots.map((_, i) => lidFrame(add(roots[Math.min(cols - 1, i + 1)].at, roots[Math.max(0, i - 1)].at, -1)));
  const scale = lidScale(lines, side);
  const curl = row.curl ?? lashes[0].curl;
  const flatter = away < 0 ? LOWER_FLATTER : ROOT_FLATTER;

  // The hairs wanted: where each roots (column position), which way it leans, how long it is.
  const total = lineLength(lines[side]);
  const wanted = lashes.flatMap((lash) => {
    const { strands } = PRESETS.find((p) => p.id === lash.preset)!;
    // Wide clusters keep their whole base on the lid (as in strandsOf).
    const half = Math.max(...strands.map((s) => Math.abs(s.offset ?? 0))) / total;
    const mid = Math.min(1 - half, Math.max(half, lash.t));
    return strands.map((strand) => {
      const t = Math.min(1, Math.max(0, mid + (strand.offset ?? 0) / total));
      let i = 0;
      while (i < cols - 2 && anchors[i + 1].t < t) i++;
      const x = i + Math.min(1, Math.max(0, (t - anchors[i].t) / (anchors[i + 1].t - anchors[i].t || 1)));
      return { lash, x, yaw: rad(lash.angle + strand.spread), length: BASE_LENGTH * lash.length * strand.length, width: strand.width ?? 1 };
    });
  });
  const longest = Math.max(...wanted.map((w) => w.length)) + MARGIN;

  let reach: number[] = Array(cols).fill(longest);
  const fan = { inner: 4, outer: 4 };
  /** Offset from the lid at distance `s` up column `c`: forward and away from the eye along the curl. */
  const rise = (c: number, s: number): { out: number; up: number } => {
    const N = 16;
    let out = 0, up = 0;
    for (let k = 0; k < N; k++) {
      const u = Math.min(1, ((k + 0.5) / N) * (s / reach[c]));
      const pitch = rad(pitchAt(curl, u) - flatter * (1 - u) ** 2);
      out += (Math.cos(pitch) * s) / N;
      up += (Math.sin(pitch) * s) / N;
    }
    return { out, up };
  };
  const heading = (c: number): V3 => {
    const t = anchors[c].t;
    const a = rad(fan.outer * t * t - fan.inner * (1 - t) * (1 - t));
    return add(add([0, 0, 0], frames[c].F, Math.cos(a)), frames[c].T, Math.sin(a));
  };
  const point = (c: number, s: number): V3 => {
    const { out, up } = rise(c, s);
    return add(add(roots[c].at, heading(c), out), [0, away, 0], up);
  };

  /** Follow each hair up the sheet: at every distance, find the spot across it (seen from above) where the hair passes. */
  const lay = (steps = STRAND_POINTS): { hairs: Hair[]; short: { inner: number; outer: number } } => {
    const short = { inner: 0, outer: 0 };
    // Column points at a set of distances, worked out once for all hairs.
    const LEVELS = 24;
    const table = Array.from({ length: LEVELS + 1 }, (_, l) => anchors.map((_, c) => point(c, (l / LEVELS) * longest)));
    const at = (c: number, s: number): V3 => {
      const f = Math.min(LEVELS - 1e-6, (s / longest) * LEVELS), l = Math.floor(f);
      return mix(table[l][c], table[l + 1][c], f - l);
    };
    const hairs = wanted.map((w): Hair => {
      const i = Math.min(cols - 2, Math.floor(w.x)), k = w.x - i;
      const root = mix(roots[i].at, roots[i + 1].at, k);
      const F = norm(mix(frames[i].F, frames[i + 1].F, k)), T = norm(mix(frames[i].T, frames[i + 1].T, k));
      const dir = add(add([0, 0, 0], F, Math.cos(w.yaw)), T, Math.sin(w.yaw));
      const near = Math.round(w.x);
      const path: Hair['path'] = [], widths: number[] = [];
      for (let n = 0; n <= steps; n++) {
        const u = n / steps, s = u * w.length;
        const q = add(root, dir, rise(near, s).out);
        let best = { d: Infinity, x: w.x };
        for (let c = 0; c < cols - 1; c++) {
          const a = at(c, s), b = at(c + 1, s);
          const dx = b[0] - a[0], dz = b[2] - a[2];
          const f = Math.min(1, Math.max(0, ((q[0] - a[0]) * dx + (q[2] - a[2]) * dz) / (dx * dx + dz * dz || 1)));
          const d = Math.hypot(q[0] - a[0] - dx * f, q[2] - a[2] - dz * f);
          if (d < best.d - 1e-9) best = { d, x: c + f };
        }
        if (n === 0) best = { d: 0, x: w.x };
        if (best.x <= 1e-6 && best.d > 1e-4) short.inner = Math.max(short.inner, best.d);
        if (best.x >= cols - 1 - 1e-6 && best.d > 1e-4) short.outer = Math.max(short.outer, best.d);
        path.push({ x: best.x, s });
        widths.push(Math.max(MIN_WIDTH, widthAt(u, w.lash.thickness, w.width)));
      }
      return { lash: w.lash, path, widths };
    });
    return { hairs, short };
  };

  // Spread the ends until every hair is on the sheet, then trim each column to the hairs near it.
  // (Hairs stray furthest at the tip, so a few points each are enough to tell.)
  let laid = lay(3);
  while ((laid.short.inner && fan.inner < FAN_MAX) || (laid.short.outer && fan.outer < FAN_MAX)) {
    if (laid.short.inner) fan.inner += FAN_STEP;
    if (laid.short.outer) fan.outer += FAN_STEP;
    laid = lay(3);
  }
  laid = lay();
  const need = Array(cols).fill(longest * 0.35) as number[];
  for (const h of laid.hairs) for (const { x, s } of h.path) for (let c = Math.max(0, Math.ceil(x - 1.5)); c <= Math.min(cols - 1, x + 1.5); c++) need[c] = Math.max(need[c], s + MARGIN);
  for (let c = 1; c < cols; c++) need[c] = Math.max(need[c], need[c - 1] * 0.75);
  for (let c = cols - 2; c >= 0; c--) need[c] = Math.max(need[c], need[c + 1] * 0.75);
  reach = need.map((r) => Math.min(r, longest));
  laid = lay();

  // Points: exported ones are lengthened by what the Sim's eye sliders take off again.
  const move = nearestMove(line);
  const rest: V3[] = [], shown: V3[] = [];
  for (let c = 0; c < cols; c++) {
    const lid = roots[c].skin.blend ?? TYPICAL;
    for (let r = 0; r < RUNGS; r++) {
      const u = r / (RUNGS - 1);
      const at = add(roots[c].at, add(point(c, u * reach[c]), roots[c].at, -1), 1 / scale);
      const pull = move?.(...at) ?? lid;
      rest.push(at);
      shown.push(add(shownRoots[c], add(add(add(at, roots[c].at, -1), pull, followAt(u)), lid, -1), scale));
    }
  }
  const gap = roots.slice(1).map((_, c): [number, number] => {
    const flat = (s: number) => len(add(point(c + 1, s), point(c, s), -1));
    return [flat(0), flat(Math.min(reach[c], reach[c + 1]))];
  });
  return { side, row: row.id, skin: roots.map((r) => r.skin), reach, rest, shown, uv: [], hairs: laid.hairs, gap, tall: Math.max(...reach) };
}

/** A patch of the region: pixels, with the gutter already taken off. */
interface Patch {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Where each column falls across a patch (0..1), by average width so no part is painted much coarser than the rest. */
function columnsAcross(s: Sheet): number[] {
  const across = [0];
  s.gap.forEach(([a, b], c) => across.push(across[c] + (a + b) / 2));
  return across.map((v) => v / across[across.length - 1]);
}

/** Much faster than Math.hypot, which matters once per pixel. */
const dist = (x: number, y: number) => Math.sqrt(x * x + y * y);

/** Draws hairs into the region: smooth-edged, tapering lines, measured in true size so they aren't stretched. */
function paint(image: Img, s: Sheet, p: Patch, colourOf: (l: Lash) => string): void {
  const across = columnsAcross(s);
  const { width, rgba } = image;
  const SUB = [-1 / 3, 0, 1 / 3];
  for (const h of s.hairs) {
    const c = parseInt(colourOf(h.lash).slice(1), 16);
    const rgb = [(c >> 16) & 255, (c >> 8) & 255, c & 255];
    const my = s.tall / p.h; // metres per pixel up the sheet
    const pts = h.path.map(({ x, s: up }) => {
      const i = Math.min(across.length - 2, Math.floor(x));
      const px = across[i] + (across[i + 1] - across[i]) * (x - i);
      const wide = s.gap[i][0] + (s.gap[i][1] - s.gap[i][0]) * Math.min(1, up / s.tall);
      return { x: p.x + px * p.w, y: p.y + (up / s.tall) * p.h, mx: wide / ((across[i + 1] - across[i]) * p.w) };
    });
    // Start a little below the lid, so the root isn't a faded edge.
    pts.unshift({ ...pts[0], x: pts[0].x - (pts[1].x - pts[0].x) * 0.2, y: Math.max(pts[0].y - 2.5, p.y - GUTTER + 1) });
    const widths = [h.widths[0], ...h.widths];
    const reachPx = Math.ceil(Math.max(...widths) / 2 / Math.min(my, ...pts.map((q) => q.mx))) + 2;
    const x0 = Math.max(p.x - GUTTER + 1, Math.floor(Math.min(...pts.map((q) => q.x)) - reachPx)), x1 = Math.min(p.x + p.w + GUTTER - 2, Math.ceil(Math.max(...pts.map((q) => q.x)) + reachPx));
    const y0 = Math.max(p.y - GUTTER + 1, Math.floor(Math.min(...pts.map((q) => q.y)) - reachPx)), y1 = Math.min(p.y + p.h + GUTTER - 2, Math.ceil(Math.max(...pts.map((q) => q.y)) + reachPx));
    if (x1 < x0 || y1 < y0) continue;
    const bw = x1 - x0 + 1;
    const cover = new Float32Array(bw * (y1 - y0 + 1));
    for (let k = 1; k < pts.length; k++) {
      const a = pts[k - 1], b = pts[k];
      const mx = (a.mx + b.mx) / 2, soft = Math.min(mx, my);
      const vx = (b.x - a.x) * mx, vy = (b.y - a.y) * my, vv = vx * vx + vy * vy || 1;
      const rx = Math.max(widths[k - 1], widths[k]) / 2 / mx + 1.5, ry = Math.max(widths[k - 1], widths[k]) / 2 / my + 1.5;
      for (let y = Math.max(y0, Math.floor(Math.min(a.y, b.y) - ry)); y <= Math.min(y1, Math.ceil(Math.max(a.y, b.y) + ry)); y++)
        for (let x = Math.max(x0, Math.floor(Math.min(a.x, b.x) - rx)); x <= Math.min(x1, Math.ceil(Math.max(a.x, b.x) + rx)); x++) {
          // Most pixels in the box are nowhere near the hair: skip them.
          const cx = (x + 0.5 - a.x) * mx, cy = (y + 0.5 - a.y) * my;
          const cf = Math.min(1, Math.max(0, (cx * vx + cy * vy) / vv));
          const gap = dist(cx - vx * cf, cy - vy * cf) - (widths[k - 1] + (widths[k] - widths[k - 1]) * cf) / 2;
          if (gap > (mx + my) * 0.75) continue;
          const at = (y - y0) * bw + x - x0;
          if (cover[at] >= 1) continue;
          let sum = 0;
          for (const oy of SUB)
            for (const ox of SUB) {
              const qx = (x + 0.5 + ox - a.x) * mx, qy = (y + 0.5 + oy - a.y) * my;
              const f = Math.min(1, Math.max(0, (qx * vx + qy * vy) / vv));
              const d = dist(qx - vx * f, qy - vy * f);
              sum += Math.min(1, Math.max(0, ((widths[k - 1] + (widths[k] - widths[k - 1]) * f) / 2 - d) / (soft / 3) + 0.5));
            }
          cover[at] = Math.max(cover[at], sum / 9);
        }
    }
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const a = cover[(y - y0) * bw + x - x0];
        if (a <= 0) continue;
        const o = (y * width + x) * 4, under = rgba[o + 3] / 255, sum = a + under * (1 - a);
        for (let k = 0; k < 3; k++) rgba[o + k] = (rgb[k] * a + rgba[o + k] * under * (1 - a)) / sum;
        rgba[o + 3] = sum * 255;
      }
  }
}

/** What makes two eyes' lashes the same picture. */
const recipe = (s: Sheet) => JSON.stringify(s.hairs.map(({ lash: l }) => [l.t.toFixed(4), l.preset, l.length, l.thickness, l.angle, l.color].join()).sort());

export interface PaintOptions {
  /** Draw only these lashes (the sheets still have the shape that fits all of them). */
  only?: Lash[];
  /** Draw every lash in this colour. */
  colour?: string;
}

/** Every sheet for a set of lashes, with its texture. */
export function buildSheets(line: LashLine, lashes: Lash[], rows: LashRow[], opts: PaintOptions = {}): BuiltSheets {
  const sheets: Sheet[] = [];
  for (const row of rows) {
    const lines = lidOf(line, row)?.lines;
    if (!lines) continue;
    for (const side of ['left', 'right'] as const) {
      const mine = lashes.filter((l) => l.row === row.id && l.side === side);
      // Previewing a few lashes only needs the sheets they're on.
      const wanted = opts.only ? mine.some((l) => opts.only!.includes(l)) : mine.length > 0;
      if (wanted && lines[side].length > 1) sheets.push(buildSheet(line, side, row, mine));
    }
  }

  // Matching eyes share a patch. The patches are stacked, taller sheets getting more pixels.
  const groups: Sheet[][] = [];
  for (const s of sheets) {
    const twin = groups.find(([g]) => g.row === s.row && g.side !== s.side && recipe(g) === recipe(s));
    if (twin && !opts.only) twin.push(s);
    else groups.push([s]);
  }
  const image: Img = { width: REGION_W, height: REGION_H, rgba: new Uint8ClampedArray(REGION_W * REGION_H * 4) };
  const all = groups.reduce((n, [s]) => n + s.tall, 0);
  let y = 0;
  for (const group of groups) {
    const h = (REGION_H * group[0].tall) / all;
    const patch: Patch = { x: GUTTER, y: Math.round(y) + GUTTER, w: REGION_W - GUTTER * 2, h: Math.floor(h) - GUTTER * 2 };
    y += h;
    const first = group[0];
    const drawn = opts.only ? { ...first, hairs: first.hairs.filter((x) => opts.only!.includes(x.lash)) } : first;
    paint(image, drawn, patch, (l) => opts.colour ?? l.color);
    for (const s of group) {
      const across = columnsAcross(first);
      s.uv = s.rest.map((_, i) => {
        const c = Math.floor(i / RUNGS), up = ((i % RUNGS) / (RUNGS - 1)) * s.reach[c];
        return [(patch.x + across[c] * patch.w) / REGION_W, (patch.y + Math.min(1, up / first.tall) * patch.h) / REGION_H];
      });
    }
  }
  return { sheets, image };
}

/** Triangles of one sheet's grid (front side). */
function gridIndices(s: Sheet, first: number): number[] {
  const out: number[] = [];
  for (let c = 0; c + 1 < s.reach.length; c++)
    for (let r = 0; r + 1 < RUNGS; r++) {
      const a = first + c * RUNGS + r, b = a + RUNGS;
      out.push(a, a + 1, b, b, a + 1, b + 1);
    }
  return out;
}

/** Per-point normal and across-the-sheet direction. */
function shading(pts: V3[]): { normals: V3[]; across: V3[] } {
  const cols = pts.length / RUNGS;
  const across: V3[] = [], normals: V3[] = [];
  pts.forEach((_, i) => {
    const c = Math.floor(i / RUNGS), r = i % RUNGS;
    const x = norm(add(pts[Math.min(cols - 1, c + 1) * RUNGS + r], pts[Math.max(0, c - 1) * RUNGS + r], -1));
    const y = norm(add(pts[c * RUNGS + Math.min(RUNGS - 1, r + 1)], pts[c * RUNGS + Math.max(0, r - 1)], -1));
    const n = norm(cross(x, y));
    across.push(x);
    normals.push(n);
  });
  // Use the side that faces up at the roots, on both eyes.
  let up = 0;
  for (let i = 0; i < normals.length; i += RUNGS) up += normals[i][1];
  if (up < 0) normals.forEach((n, i) => (normals[i] = [-n[0], -n[1], -n[2]]));
  return { normals, across };
}

/** The sheets as one mesh for the game: each drawn twice, facing both ways, as CC lashes are. */
export function sheetMesh({ sheets }: BuiltSheets): GameMesh {
  const out = { positions: [] as number[], normals: [] as number[], tangents: [] as number[], uv0: [] as number[], source: [] as SkinPoint[], follow: [] as number[], indices: [] as number[] };
  for (const s of sheets) {
    const { normals, across } = shading(s.rest);
    // Wind triangles to match the normals (the two eyes are mirror images).
    const [a, b, c] = gridIndices(s, 0).slice(0, 3).map((i) => s.rest[i]);
    const outward = cross(add(b, a, -1), add(c, a, -1));
    const flip = outward[0] * normals[0][0] + outward[1] * normals[0][1] + outward[2] * normals[0][2] < 0;
    for (const face of [1, -1]) {
      const first = out.positions.length / 3;
      s.rest.forEach((p, i) => {
        out.positions.push(...p);
        out.normals.push(...normals[i].map((v) => v * face));
        out.tangents.push(...across[i]);
        out.uv0.push(REGION_U + s.uv[i][0] * REGION_DU, REGION_V + s.uv[i][1] * REGION_DV);
        out.source.push(s.skin[Math.floor(i / RUNGS)]);
        out.follow.push(Math.round(followAt((i % RUNGS) / (RUNGS - 1)) * 0x3f));
      });
      const tris = gridIndices(s, first);
      if (flip === (face === 1)) for (let t = 0; t < tris.length; t += 3) [tris[t + 1], tris[t + 2]] = [tris[t + 2], tris[t + 1]];
      out.indices.push(...tris);
    }
  }
  return out;
}

/** The sheets as they'll look on this Sim, for the 3D view (single-sided; draw both faces). */
export function sheetPreview({ sheets }: BuiltSheets): { positions: number[]; normals: number[]; uvs: number[]; indices: number[] } {
  const out = { positions: [] as number[], normals: [] as number[], uvs: [] as number[], indices: [] as number[] };
  for (const s of sheets) {
    out.indices.push(...gridIndices(s, out.positions.length / 3));
    const { normals } = shading(s.shown);
    s.shown.forEach((p, i) => (out.positions.push(...p), out.normals.push(...normals[i]), out.uvs.push(...s.uv[i])));
  }
  return out;
}

/** Each hair's centre line in the 3D view, with its width, for matching the pointer. */
export function hairLines({ sheets }: BuiltSheets): { lash: Lash; centre: V3[]; widths: number[] }[] {
  return sheets.flatMap((s) =>
    s.hairs.map((h) => ({
      lash: h.lash,
      widths: h.widths,
      centre: h.path.map(({ x, s: up }) => {
        const c = Math.min(s.reach.length - 2, Math.floor(x));
        const on = (col: number): V3 => {
          const f = Math.min(RUNGS - 1 - 1e-6, (up / s.reach[col]) * (RUNGS - 1)), r = Math.floor(f);
          return mix(s.shown[col * RUNGS + r], s.shown[col * RUNGS + r + 1], f - r);
        };
        return mix(on(c), on(c + 1), x - c);
      }),
    })),
  );
}
