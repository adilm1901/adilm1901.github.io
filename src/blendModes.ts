/**
 * In-game blend modes: one per CAS part `CompositionMethod`, named by the
 * effect it has in game, with an emulation for the 3D preview.
 *
 * HOW ACCURATE IS THIS?
 * EA has never published the skin compositing shader, and no community
 * reverse-engineering of the actual maths exists (only behavioural notes from
 * creators). So:
 *  - Method 0 is EXACT: "as-is, no blending" is plain alpha compositing.
 *  - Methods 1-4 are EMULATIONS built from the documented in-game behaviour,
 *    using the nearest standard blend maths. Their tuning numbers live in
 *    TUNING below, tuned by comparing exports with the game.
 *
 * Everything works per channel on sRGB values in 0..1:
 *   b = skin underneath, s = painted colour, a = painted alpha.
 * The maths runs in the head's shader (BLEND_GLSL) with TUNING baked in.
 */

export type CompositionMethod = 0 | 1 | 2 | 3 | 4;

export interface BlendMode {
  method: CompositionMethod;
  name: string;
  /** What it looks like in game, in plain words. */
  effect: string;
  /** Typical EA use. */
  usedFor: string;
  exact: boolean;
}

export const BLEND_MODES: BlendMode[] = [
  {
    method: 0,
    name: 'As painted',
    effect: 'Exact colours with no blending into the skin. Crisp, but very soft see-through edges can look pixelated on default skins.',
    usedFor: 'Eyeliner, face paint, beauty marks, freckles, brows',
    exact: true,
  },
  {
    method: 1,
    name: 'Tattoo ink',
    effect: 'EA’s tattoo / skin-overlay blend. Colour sinks into the skin like ink under the surface.',
    usedFor: 'Tattoos, skin overlays',
    exact: false,
  },
  {
    method: 2,
    name: 'Soft makeup',
    effect: 'Fades gently into the skintone so gradients melt in. Strong colours can look a little muddy or washed out.',
    usedFor: 'Eyeshadow, blush',
    exact: false,
  },
  {
    method: 3,
    name: 'Skin detail',
    effect: 'Greyscale and translucent detail sinks into any skintone. Whites fade away; darks become shading.',
    usedFor: 'Creases, skin details, face shading',
    exact: false,
  },
  {
    method: 4,
    name: 'Lipstick',
    effect: 'EA’s lipstick blend. Sheer in game, even fully painted: about as see-through as Soft makeup. Soft or low-opacity strokes come out sheerer still. Shine isn’t part of the blend: pick a finish when you export.',
    usedFor: 'Lipstick',
    exact: false,
  },
];

export const blendMode = (m: CompositionMethod) => BLEND_MODES[m];

/** Emulation knobs. Adjust these by comparing exports with the game. */
export const TUNING = {
  /** 1: how much the ink multiplies into the skin vs. keeps its own colour. */
  tattooSink: 0.55,
  /** 2: how much of the raw colour survives on top of the soft-light blend. */
  softKeep: 0.4,
  /** 2: alpha curve exponent (>1 = see-through areas fade out more, so gradients melt). */
  softFade: 1.35,
  /** 4: lipstick coverage in game is sheer: about as see-through as blend 2, or more. */
  lipFade: 1.35,
  /** 4: most coverage even fully painted paint reaches (1 = solid). */
  lipCover: 0.6,
};

// ---- Shader version (reads TUNING) ----------------------------------------------
const f = (n: number) => n.toFixed(4);
export const BLEND_GLSL = /* glsl */ `
vec3 softLightD(vec3 b) { return mix(((16.0 * b - 12.0) * b + 4.0) * b, sqrt(b), step(0.25, b)); }
vec3 softLight(vec3 b, vec3 s) {
  return mix(b - (1.0 - 2.0 * s) * b * (1.0 - b), b + (2.0 * s - 1.0) * (softLightD(b) - b), step(0.5, s));
}
vec3 blendLayer(vec3 b, vec4 p, float opacity, float method) {
  vec3 s = p.rgb;
  float a = p.a * opacity;
  if (method < 0.5) return mix(b, s, a);
  if (method < 1.5) return mix(b, mix(s, b * s, ${f(TUNING.tattooSink)}), a);
  if (method < 2.5) return mix(b, mix(softLight(b, s), s, ${f(TUNING.softKeep)}), pow(a, ${f(TUNING.softFade)}));
  if (method < 3.5) return mix(b, b * s, a);
  return mix(b, s, ${f(TUNING.lipCover)} * pow(a, ${f(TUNING.lipFade)}));
}
`;
