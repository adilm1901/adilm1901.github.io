/**
 * The calibration texture: one 4x4 grid of test patches, tiled across the
 * whole CAS texture.
 *
 * WHY tile it everywhere: we don't know the exact UV layout of the face in the
 * Sims 4 atlas yet. Tiling means whatever part of the atlas lands on the face,
 * a few complete grids are visible there, so no UV knowledge is needed.
 *
 * WHY these patches: each row isolates one question about the game's blend.
 * - Greys: does mid-grey leave the skin unchanged (overlay/soft light), or does
 *   everything darken (multiply) or show as-is (normal)?
 * - Primaries + white: is colour applied as-is, or relative to the skin?
 * - Makeup colours: real-world colours we care about, incl. near-black liner.
 * - Alpha ramp: is transparency respected linearly (strength control)?
 */

export type RGB = [number, number, number]; // 0..255
export interface Patch {
  label: string;
  color: RGB;
  alpha: number; // 0..1
}

export const PATCHES: Patch[][] = [
  [
    { label: 'Black', color: [0, 0, 0], alpha: 1 },
    { label: 'Grey 25%', color: [64, 64, 64], alpha: 1 },
    { label: 'Grey 50%', color: [128, 128, 128], alpha: 1 },
    { label: 'Grey 75%', color: [191, 191, 191], alpha: 1 },
  ],
  [
    { label: 'White', color: [255, 255, 255], alpha: 1 },
    { label: 'Red', color: [220, 40, 40], alpha: 1 },
    { label: 'Green', color: [40, 180, 60], alpha: 1 },
    { label: 'Blue', color: [40, 70, 220], alpha: 1 },
  ],
  [
    { label: 'Lipstick', color: [176, 48, 60], alpha: 1 },
    { label: 'Blush', color: [217, 112, 122], alpha: 1 },
    { label: 'Brown', color: [138, 82, 54], alpha: 1 },
    { label: 'Liner', color: [26, 20, 20], alpha: 1 },
  ],
  [
    { label: 'Lipstick 100%', color: [176, 48, 60], alpha: 1 },
    { label: 'Lipstick 75%', color: [176, 48, 60], alpha: 0.75 },
    { label: 'Lipstick 50%', color: [176, 48, 60], alpha: 0.5 },
    { label: 'Lipstick 25%', color: [176, 48, 60], alpha: 0.25 },
  ],
];

/** Tile size in texture pixels at full resolution. 4 patches of 60px + gaps. */
export const TILE = 256;

/**
 * Draw one grid with its top-left at (ox, oy), `size` pixels across.
 * Gaps between patches are left transparent so patch edges are easy to see in-game.
 */
export function drawTile(ctx: CanvasRenderingContext2D, ox: number, oy: number, size: number): void {
  const cell = size / 4;
  const gap = Math.max(1, Math.round(cell * 0.06));
  PATCHES.forEach((row, r) =>
    row.forEach((p, c) => {
      ctx.fillStyle = `rgba(${p.color.join(',')},${p.alpha})`;
      ctx.fillRect(ox + c * cell + gap, oy + r * cell + gap, cell - 2 * gap, cell - 2 * gap);
    }),
  );
}

/** Full-size calibration texture: the grid repeated over the whole canvas. */
export function makeCalibrationCanvas(w: number, h: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  for (let y = 0; y < h; y += TILE) for (let x = 0; x < w; x += TILE) drawTile(ctx, x, y, TILE);
  return canvas;
}
