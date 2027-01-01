import type { Tool } from './config';

export interface BrushSettings {
  tool: Tool;
  color: string; // #rrggbb
  /** Freckles: dots dropped per dab. */
  density: number;
  /** Freckles: average dot radius in texture pixels. */
  dotSize: number;
  /** Freckles: 0..1 random variation in dot size, shade and strength. */
  variation: number;
  /** Blend tool: 0..1, how far colour spreads (blur radius). */
  diffuse: number;
  /** Radius in texture pixels. */
  size: number;
  /** 0 = fully soft falloff, 1 = hard edge. */
  hardness: number;
  /** Alpha of a single stamp. Overlapping stamps build up, like an airbrush. */
  flow: number;
  erase: boolean;
}

/** Axis-aligned box of texture pixels touched during a stroke (for cheap undo). */
export class DirtyRect {
  minX = Infinity;
  minY = Infinity;
  maxX = -Infinity;
  maxY = -Infinity;

  add(x: number, y: number, r: number): void {
    this.minX = Math.min(this.minX, x - r);
    this.minY = Math.min(this.minY, y - r);
    this.maxX = Math.max(this.maxX, x + r);
    this.maxY = Math.max(this.maxY, y + r);
  }

  reset(): void {
    this.minX = this.minY = Infinity;
    this.maxX = this.maxY = -Infinity;
  }

  /** Integer rect clamped to the canvas, or null if nothing was touched. */
  clamp(w: number, h: number): { x: number; y: number; w: number; h: number } | null {
    const x0 = Math.max(0, Math.floor(this.minX));
    const y0 = Math.max(0, Math.floor(this.minY));
    const x1 = Math.min(w, Math.ceil(this.maxX) + 1);
    const y1 = Math.min(h, Math.ceil(this.maxY) + 1);
    if (x1 <= x0 || y1 <= y0) return null;
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }
}

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Draw one soft round dab centred at (x, y) in canvas pixels. */
export function stamp(ctx: CanvasRenderingContext2D, x: number, y: number, radius: number, b: BrushSettings): void {
  const [r, g, bl] = hexToRgb(b.color);
  const grad = ctx.createRadialGradient(x, y, 0, x, y, radius);
  const solid = `rgba(${r},${g},${bl},1)`;
  const core = Math.min(b.hardness, 0.97);
  grad.addColorStop(0, solid);
  grad.addColorStop(core, solid);
  // Ease out in a curve. A straight fade leaves a visible ridge at the core and at the rim.
  for (let i = 1; i <= 8; i++) {
    const t = i / 8;
    grad.addColorStop(core + (1 - core) * t, `rgba(${r},${g},${bl},${1 - t * t * (3 - 2 * t)})`);
  }

  ctx.save();
  ctx.globalAlpha = b.flow;
  // destination-out removes alpha where we draw: a proper eraser on a transparent layer.
  ctx.globalCompositeOperation = b.erase ? 'destination-out' : 'source-over';
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/** Darken (f < 1) or lighten (f > 1) a hex colour. */
function shade(hex: string, f: number): string {
  const [r, g, b] = hexToRgb(hex).map((c) => Math.round(Math.min(255, Math.max(0, c * f))));
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, '0')}`;
}

/**
 * Freckles: a spray of small soft dots inside the brush circle.
 *
 * WHY random size/shade/strength per dot: real freckles are irregular. A
 * uniform dot pattern instantly reads as a texture stamp rather than skin.
 */
export function scatter(ctx: CanvasRenderingContext2D, x: number, y: number, radius: number, b: BrushSettings, rect: DirtyRect): void {
  const v = b.variation;
  for (let i = 0; i < b.density; i++) {
    // sqrt() gives a uniform spread over the disc instead of clumping at the centre.
    const a = Math.random() * Math.PI * 2;
    const d = Math.sqrt(Math.random()) * radius;
    const px = x + Math.cos(a) * d;
    const py = y + Math.sin(a) * d;
    const r = Math.max(0.6, b.dotSize * (1 + (Math.random() * 2 - 1) * v * 0.7));
    stamp(ctx, px, py, r, {
      ...b,
      color: shade(b.color, 1 + (Math.random() * 2 - 1) * v * 0.25),
      hardness: 0.35,
      flow: b.flow * (1 - Math.random() * v * 0.6),
    });
    rect.add(px, py, r);
  }
}

/**
 * Beauty mark: one placed mole with a slightly darker, firmer core, which is
 * what makes it read as raised pigment rather than a flat dot.
 */
export function beautyMark(ctx: CanvasRenderingContext2D, x: number, y: number, radius: number, b: BrushSettings, rect: DirtyRect): void {
  stamp(ctx, x, y, radius, { ...b, hardness: 0.55 });
  stamp(ctx, x, y, radius * 0.6, { ...b, color: shade(b.color, 0.8), hardness: 0.6, flow: b.flow * 0.6 });
  rect.add(x, y, radius);
}

/**
 * Blend tool: softens and spreads paint that's already on the layer, like
 * Facecard's / Makeup Mania's "Blender". It never adds colour.
 *
 * How: blur a small square around the dab (two box-blur passes ≈ Gaussian),
 * then mix the blurred pixels back in through a soft round mask, so the centre
 * of the brush blends most and the rim not at all.
 *
 * WHY premultiplied alpha: blending a red pixel with a transparent one must
 * give half-transparent red, not half-transparent dark red. Working on
 * colour x alpha avoids that dark fringe around soft edges.
 *
 * `b.diffuse` (0..1) sets how far colour spreads (blur radius); `b.flow` how
 * strongly each dab blends.
 */
export function blendDab(ctx: CanvasRenderingContext2D, x: number, y: number, radius: number, b: BrushSettings, rect: DirtyRect): void {
  const blurR = Math.max(1, Math.round(radius * (0.15 + 0.45 * b.diffuse)));
  const W = ctx.canvas.width;
  const H = ctx.canvas.height;
  const x0 = Math.max(0, Math.floor(x - radius - blurR));
  const y0 = Math.max(0, Math.floor(y - radius - blurR));
  const x1 = Math.min(W, Math.ceil(x + radius + blurR) + 1);
  const y1 = Math.min(H, Math.ceil(y + radius + blurR) + 1);
  const w = x1 - x0;
  const h = y1 - y0;
  if (w <= 0 || h <= 0) return;

  const img = ctx.getImageData(x0, y0, w, h);
  const d = img.data;
  const n = w * h;
  const src = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    const a = d[i * 4 + 3] / 255;
    src[i * 4] = d[i * 4] * a;
    src[i * 4 + 1] = d[i * 4 + 1] * a;
    src[i * 4 + 2] = d[i * 4 + 2] * a;
    src[i * 4 + 3] = a;
  }
  let blur = boxBlur(src, w, h, blurR, true);
  blur = boxBlur(blur, w, h, blurR, false);
  blur = boxBlur(blur, w, h, blurR, true);
  blur = boxBlur(blur, w, h, blurR, false);

  for (let py = 0; py < h; py++) {
    for (let px = 0; px < w; px++) {
      const dist = Math.hypot(x0 + px + 0.5 - x, y0 + py + 0.5 - y) / radius;
      if (dist >= 1) continue;
      const fall = (1 - dist * dist) ** 2;
      const m = Math.min(1, b.flow * fall);
      const i = (py * w + px) * 4;
      const a = src[i + 3] + (blur[i + 3] - src[i + 3]) * m;
      d[i + 3] = Math.round(a * 255);
      for (let c = 0; c < 3; c++) {
        const pm = src[i + c] + (blur[i + c] - src[i + c]) * m;
        d[i + c] = a > 1e-4 ? Math.round(pm / a) : 0;
      }
    }
  }
  ctx.putImageData(img, x0, y0);
  rect.add(x, y, radius);
}

/** One horizontal or vertical box-blur pass (running sum, edges clamped). */
function boxBlur(src: Float32Array, w: number, h: number, r: number, horizontal: boolean): Float32Array {
  const out = new Float32Array(src.length);
  const len = horizontal ? w : h;
  const lines = horizontal ? h : w;
  const norm = 1 / (2 * r + 1);
  for (let line = 0; line < lines; line++) {
    const idx = (k: number) => {
      const kk = Math.min(len - 1, Math.max(0, k));
      return (horizontal ? line * w + kk : kk * w + line) * 4;
    };
    for (let c = 0; c < 4; c++) {
      let sum = 0;
      for (let k = -r; k <= r; k++) sum += src[idx(k) + c];
      for (let k = 0; k < len; k++) {
        out[idx(k) + c] = sum * norm;
        sum += src[idx(k + r + 1) + c] - src[idx(k - r) + c];
      }
    }
  }
  return out;
}
