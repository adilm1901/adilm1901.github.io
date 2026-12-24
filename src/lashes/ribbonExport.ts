/**
 * The first lash format, kept for later work: every lash is its own 3D ribbon,
 * coloured by a strip of the texture. Not used by the app at the moment.
 *
 * Upper lashes only: rows on the lower lid are left out.
 *
 * What it does better than sheets: each lash has its own curl, and edges stay
 * sharp at any zoom. What it still gets wrong in game: every ribbon is moved
 * by its own nearest head points, so neighbours drift apart a little and
 * lengths change (see lashFollow.ts). tools/lashExportTest.ts keeps it working.
 *
 * To try it: export with `ribbonResources(x)` instead of `lashResources(x)`,
 * and preview with `buildLashes(line, lashes, rows, false)` (lashGeometry.ts).
 */
import type { Resource } from '../pack/dbpf';
import type { Img } from '../ripper/textures';
import { packLashes, type LashExport } from './lashExport';
import { fitToGame } from './lashFollow';
import { buildLashes } from './lashGeometry';

/** The glasses region of the CAS texture, in pixels of the 1024×2048 texture. */
const TEX_W = 1024, TEX_H = 2048;
const REGION = { x: 512, y: 128, w: 256, h: 128 };
const STRIP = 16;
/** One texture strip per colour. */
export const MAX_RIBBON_COLOURS = REGION.w / STRIP;

/** One soft-edged strip per colour: opaque in the middle, fading over the outer pixels like a round hair. */
function ribbonTexture(colours: string[]): Img {
  const rgba = new Uint8ClampedArray(TEX_W * TEX_H * 4);
  colours.forEach((hex, i) => {
    const c = parseInt(hex.slice(1), 16);
    for (let x = 1; x < STRIP - 1; x++) {
      const edge = Math.min(x - 0.5, STRIP - 1.5 - x); // px from the strip edge
      const a = Math.round(255 * Math.min(1, edge / 3));
      for (let y = REGION.y; y < REGION.y + REGION.h; y++) rgba.set([(c >> 16) & 255, (c >> 8) & 255, c & 255, a], (y * TEX_W + REGION.x + i * STRIP + x) * 4);
    }
  });
  return { width: TEX_W, height: TEX_H, rgba };
}

export function ribbonResources(x: LashExport): Resource[] {
  const m = buildLashes(x.line, x.lashes, x.rows, true);
  if (!m.indices.length) throw new Error('No lashes to export');
  if (m.colours.length > MAX_RIBBON_COLOURS) throw new Error(`Lashes can use up to ${MAX_RIBBON_COLOURS} colours`);
  const follow = fitToGame(m, x.line);
  // Texture: each vertex's colour strip, across = u, root→tip = down the strip.
  const uv0 = m.colourIndex.flatMap((ci, v) => [
    (REGION.x + ci * STRIP + 2 + m.uvs[v * 2] * (STRIP - 4)) / TEX_W,
    (REGION.y + 4 + m.uvs[v * 2 + 1] * (REGION.h - 8)) / TEX_H,
  ]);
  return packLashes(x, { ...m, uv0, follow }, ribbonTexture(m.colours), m.colours[0]);
}
