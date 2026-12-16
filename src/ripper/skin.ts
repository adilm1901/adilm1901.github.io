/**
 * Builds a Sim's skin texture the way CAS layers it:
 *
 *   skintone colour texture (the TONE's own texture, can be CC)
 *     × age/gender "detail" map (greyscale shading: nose, lips, ears)
 *     + the skintone's optional colour overlay (hue/saturation)
 *     + the TONE's age/gender overlay texture on top
 *
 * The blend maths follows SimRipper's default "soft light, then overlay"
 * approximation. EA's real shader isn't public, so treat this as close, not
 * exact.
 */
import type { Tone } from './formats';
import type { Img } from './textures';

export function compositeSkin(colour: Img, details: Img | null, tone: Tone, overlay: Img | null, shift = 0): Img {
  const { width, height } = colour;
  const out = new Uint8ClampedArray(colour.rgba);

  const det = details ? resize(details, width, height).rgba : null;
  const pass2 = tone.opacity / 100;
  // SimRipper divides two integers here, so the hue overlay only kicks in at 100% saturation.
  const overFactor = Math.floor(tone.saturation / 100);
  const over = hslToRgb(tone.hue / 240, 127 / 240, 127 / 240);

  for (let i = 0; i < out.length; i += 4) {
    for (let j = 0; j < 3; j++) {
      const c = out[i + j] / 255;
      const D = det ? det[i + j] : 128;
      const d = D / 255;
      // 1) soft light: detail over colour (keeps the colour, adds shading)
      let t = Math.min(((1 - 2 * d) * c * c + 2 * d * c) * 255 * 1.2, 255);
      // 2) overlay: detail over that, mixed by the tone's opacity
      const t2 = t > 128 ? 255 - ((255 - 2 * (D - 128)) * (255 - t)) / 256 : (2 * D * t) / 256;
      t = t2 * pass2 + t * (1 - pass2);
      // 3) optional hue overlay
      if (overFactor > 0) {
        const t3 = (t / 255) * (t + ((2 * over[j]) / 255) * (255 - t));
        t = t3 * overFactor + t * (1 - overFactor);
      }
      // 4) slight contrast boost
      out[i + j] = ((t / 255 - 0.75) * 1.1 + 0.75) * 255;
    }
  }
  if (overlay) {
    const ov = resize(overlay, width, height).rgba;
    for (let i = 0; i < out.length; i += 4) {
      const a = ov[i + 3] / 255;
      if (a === 0) continue;
      for (let j = 0; j < 3; j++) out[i + j] = out[i + j] * (1 - a) + ov[i + j] * a;
    }
  }
  // The CAS brightness slider: add the shift to the finished skin's HSV value.
  // Doing it last keeps the shading passes from amplifying it (they made
  // ±0.05 look like ±0.065), so the slider's range is exactly what the TONE says.
  if (Math.abs(shift) > 1e-4) shiftValue(out, shift);
  return { width, height, rgba: out };
}

/** Nearest-neighbour resize (textures are power-of-two multiples of each other). */
export function resize(img: Img, width: number, height: number): Img {
  if (img.width === width && img.height === height) return img;
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    const sy = Math.floor((y * img.height) / height);
    for (let x = 0; x < width; x++) {
      const sx = Math.floor((x * img.width) / width);
      const s = (sy * img.width + sx) * 4;
      const d = (y * width + x) * 4;
      rgba[d] = img.rgba[s];
      rgba[d + 1] = img.rgba[s + 1];
      rgba[d + 2] = img.rgba[s + 2];
      rgba[d + 3] = img.rgba[s + 3];
    }
  }
  return { width, height, rgba };
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const f = (t: number) => {
    t = ((t % 1) + 1) % 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  return [f(h + 1 / 3) * 255, f(h) * 255, f(h - 1 / 3) * 255];
}

/** "#rrggbb" from an ARGB swatch. */
export const argbToHex = (argb: number): string => '#' + (argb & 0xffffff).toString(16).padStart(6, '0');

/**
 * Add `shift` to every pixel's HSV value (V = max channel). Scaling all
 * three channels by the same factor changes V and keeps hue and saturation.
 */
export function shiftValue(rgba: Uint8ClampedArray, shift: number): void {
  for (let i = 0; i < rgba.length; i += 4) {
    const v = Math.max(rgba[i], rgba[i + 1], rgba[i + 2]) / 255;
    if (v === 0) continue;
    const k = Math.max(0, Math.min(1, v + shift)) / v;
    rgba[i] *= k;
    rgba[i + 1] *= k;
    rgba[i + 2] *= k;
  }
}
