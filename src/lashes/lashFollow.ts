/**
 * Makes ribbon lashes (ribbonExport.ts) keep their shape when the game reshapes the face.
 *
 * What the game does (worked out from in-game screenshots, reproduced by
 * tools/lashNearest.ts): an accessory point borrows the blend-shape movement
 * of the NEAREST head point, scaled by its vertex tag (bits 16-21, 0-3f). For
 * a lash that's right at the root, but the tip's nearest skin is the brow bone
 * or the nose, which moves differently: tips bent upwards.
 *
 * So following fades out along the strand (FOLLOW), and the part of the lid's
 * movement a point no longer gets from the game is built into its exported
 * position, using the Sim the lashes were designed on. That Sim gets them as
 * drawn (within about 1 mm); on others the roots still follow their lid.
 * tools/lashVariants.py compares recipes over designer x wearer pairs.
 */
import type { LashLine } from '../ripper/lashLine';
import { STRAND_RUNGS, STRAND_VERTS, type LashMesh } from './lashGeometry';

/** How much of the nearest skin's movement each rung takes, root to tip. */
const FOLLOW = [1, 0.75, 0.5, 0.25, 0.1, 0, 0];
/** Full strength in the vertex tag. */
const FULL = 0x3f;
/** A strand that would land further off than this (metres) moves in one piece instead. */
const TOLERANCE = 0.0012;
/** Typical lid movement (mean of seven Sims), for Sims uploaded before it was saved. */
export const TYPICAL: V3 = [0, -0.0038, 0.0018];

type V3 = [number, number, number];

/** The game's rule: how far this Sim's blend shapes move the head point nearest to a spot. Null for older files. */
export function nearestMove(line: LashLine): ((x: number, y: number, z: number) => V3) | null {
  const skin = line.skin;
  if (!skin?.rest.length) return null;
  const { rest: R, blend: B } = skin;
  return (x, y, z) => {
    let best = Infinity, at = 0;
    for (let i = 0; i < R.length; i += 3) {
      const d = (R[i] - x) ** 2 + (R[i + 1] - y) ** 2 + (R[i + 2] - z) ** 2;
      if (d < best) [best, at] = [d, i];
    }
    return [B[at], B[at + 1], B[at + 2]];
  };
}

/** Moves `mesh.positions` to where the game should start from; returns each vertex's follow strength (0-3f). */
export function fitToGame(mesh: LashMesh, line: LashLine): Uint8Array {
  const P = mesh.positions;
  const out = new Uint8Array(P.length / 3);
  const near = nearestMove(line);

  for (let first = 0; first < out.length; first += STRAND_VERTS) {
    const lid = mesh.source[first].blend ?? TYPICAL; // the whole strand should move like its root
    const offsets: V3[] = [];
    let worst = near ? 0 : Infinity;
    for (let r = 0; r < STRAND_RUNGS && worst <= TOLERANCE; r++) {
      const k = FOLLOW[r];
      const a = (first + r * 2) * 3;
      // Moving a point can change which skin is nearest, so try a few times and keep
      // the best. Both edges of the ribbon share one offset, or it would twist.
      let best = Infinity;
      let off: V3 = lid.map((d) => d * (1 - k)) as V3;
      for (let pass = 0; pass < 8; pass++) {
        const m = [a, a + 3].map((v) => near!(P[v] + off[0], P[v + 1] + off[1], P[v + 2] + off[2]));
        const miss = Math.max(...m.map((mv) => Math.hypot(...lid.map((d, c) => off[c] + k * mv[c] - d))));
        if (miss < best) [best, offsets[r]] = [miss, off];
        off = lid.map((d, c) => d - (k * (m[0][c] + m[1][c])) / 2) as V3;
      }
      worst = Math.max(worst, best);
    }
    const onePiece = worst > TOLERANCE;
    for (let v = 0; v < STRAND_VERTS; v++) {
      const r = (v >> 1) % STRAND_RUNGS; // front copy, then the same rungs for the back
      const off = onePiece ? lid : offsets[r];
      for (let c = 0; c < 3; c++) P[(first + v) * 3 + c] += off[c];
      out[first + v] = onePiece ? 0 : Math.round(FOLLOW[r] * FULL);
    }
  }
  return out;
}
