import { BLEND_MODES, blendChannel } from '../blendModes';
import { overlay } from '../skintone';

/**
 * Candidate blend models: our guesses for what each CASP CompositionMethod
 * does. The calibration test exists to find out which (if any) matches.
 *
 * All work per channel on sRGB values in 0..1: b = skin underneath,
 * s = texture colour. The texture's alpha then mixes skin -> result.
 * These are the standard Photoshop/W3C formulas, so a match tells us exactly
 * which maths to put in the preview shader and exporter.
 */
export type BlendFn = (b: number, s: number) => number;
/** Full per-channel composite including alpha (used for the app's own emulations). */
export type PixelFn = (b: number, s: number, a: number) => number;

const softLightD = (b: number) => (b <= 0.25 ? ((16 * b - 12) * b + 4) * b : Math.sqrt(b));

export interface Model {
  id: string;
  name: string;
  note: string;
  fn: BlendFn;
  /** If set, replaces the standard "mix(skin, fn(skin, s), alpha)" composite. */
  px?: PixelFn;
}

/** The app's current preview emulation for each CompositionMethod: the thing being tested. */
const APP_MODELS: Model[] = BLEND_MODES.map((m) => ({
  id: `app-m${m.method}`,
  name: `App m${m.method}: ${m.name}`,
  note: m.exact ? 'Exact (alpha over)' : 'App’s approximation',
  fn: (_b, s) => s,
  px: (b, s, a) => blendChannel(m.method, b, s, a),
}));

/** Textbook blend modes, for when none of the app's guesses match. */
const STANDARD_MODELS: Model[] = [
  { id: 'normal', name: 'Normal', fn: (_b, s) => s, note: 'Exact colour, ignores skin' },
  { id: 'multiply', name: 'Multiply', fn: (b, s) => b * s, note: 'Only darkens; white = invisible' },
  { id: 'overlay', name: 'Overlay', fn: overlay, note: '50% grey = invisible' },
  {
    id: 'softlight',
    name: 'Soft light',
    fn: (b, s) => (s <= 0.5 ? b - (1 - 2 * s) * b * (1 - b) : b + (2 * s - 1) * (softLightD(b) - b)),
    note: 'Gentler overlay; 50% grey = invisible',
  },
  { id: 'hardlight', name: 'Hard light', fn: (b, s) => overlay(s, b), note: 'Overlay driven by texture; strong' },
  { id: 'screen', name: 'Screen', fn: (b, s) => 1 - (1 - b) * (1 - s), note: 'Only lightens; black = invisible' },
];

export const MODELS: Model[] = [...APP_MODELS, ...STANDARD_MODELS];

/** Composite RGBA pixels (unpremultiplied, 0..255) over a flat skin colour with the given model. */
export function compositeOverSkin(data: Uint8ClampedArray, skin: [number, number, number], model: Model): void {
  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3] / 255;
    for (let c = 0; c < 3; c++) {
      const b = skin[c];
      const s = data[i + c] / 255;
      const out = model.px ? model.px(b, s, a) : b + (model.fn(b, s) - b) * a;
      data[i + c] = Math.round(Math.min(1, Math.max(0, out)) * 255);
    }
    data[i + 3] = 255;
  }
}
