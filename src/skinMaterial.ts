import * as THREE from 'three';
import type { LayerStack } from './layers';
import { BLEND_GLSL } from './blendModes';
import { hexToRgb01 } from './skintone';
import { slotsFor } from './pack/makeup';

/** Every eyebrow in the game and CC uses sort layer 7000 (tools/browSurvey.ts). */
const BROWS_SORT_LAYER = 7000;

/**
 * A normal lit MeshStandardMaterial whose albedo is replaced by our own layer
 * compositor. onBeforeCompile lets us keep Three's lighting and only swap the
 * "what colour is this pixel" step (the <map_fragment> chunk).
 */
export function createSkinMaterial(stack: LayerStack): { material: THREE.MeshStandardMaterial; sync: () => void } {
  const vec = (hex: string) => new THREE.Vector3(...hexToRgb01(hex));
  const uniforms: Record<string, THREE.IUniform> = {
    uSkin: { value: vec(stack.skin) },
    uBase: { value: stack.baseTexture },
    uHasBase: { value: 0 },
    uBrows: { value: stack.browsTexture },
    uHasBrows: { value: 0 },
  };
  stack.layers.forEach((l, i) => {
    uniforms[`uL${i}`] = { value: l.texture };
    uniforms[`uO${i}`] = { value: 1 }; // opacity (0 when hidden)
    uniforms[`uM${i}`] = { value: l.method }; // in-game CompositionMethod
  });

  // Setting `map` only makes Three define USE_MAP and pass the vMapUv varying.
  const material = new THREE.MeshStandardMaterial({ map: stack.layers[0].texture, roughness: 0.75, metalness: 0 });

  /**
   * Draw in the game's order: each part's sort layer, low to high (ties keep
   * the layer list's order). So eyeshadow 5200 < liner 5300 < lipstick 5500 <
   * blush 5600 < the Sim's brows 7000 < face paint 7500, as in CAS.
   */
  const keyed: { d: number | 'brows'; sort: number }[] = stack.layers.map((l, i) => ({ d: i, sort: slotsFor(l.id)[0]?.sortLayer ?? 0 }));
  keyed.push({ d: 'brows', sort: BROWS_SORT_LAYER });
  const drawOrder = keyed.sort((a, b) => a.sort - b.sort).map((k) => k.d);

  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    const decls = [
      'uniform vec3 uSkin; uniform sampler2D uBase; uniform float uHasBase; uniform sampler2D uBrows; uniform float uHasBrows;',
      ...stack.layers.map((_, i) => `uniform sampler2D uL${i}; uniform float uO${i}; uniform float uM${i};`),
      BLEND_GLSL,
      /* glsl */ `
      vec3 srgbToLinear(vec3 c) { return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }`,
    ].join('\n');

    const body = [
      'vec3 col = uSkin;',
      // The built-in head's lips and lash line: part of the skin, so makeup covers them.
      '#ifdef USE_COLOR\ncol *= vColor.rgb;\n#endif',
      'vec4 bt = texture2D(uBase, vMapUv);',
      'col = mix(col, bt.rgb, bt.a * uHasBase);',
      ...drawOrder.map((d) =>
        d === 'brows'
          ? 'col = blendLayer(col, texture2D(uBrows, vMapUv), uHasBrows, 0.0);'
          : `col = blendLayer(col, texture2D(uL${d}, vMapUv), uO${d}, uM${d});`,
      ),
      'diffuseColor.rgb *= srgbToLinear(col);',
    ].join('\n');

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${decls}`)
      .replace('#include <map_fragment>', body)
      .replace('#include <color_fragment>', ''); // used above, under the makeup instead of over it
  };

  /** Push layer/skin state into uniforms. Cheap; call every frame. */
  const sync = () => {
    uniforms.uSkin.value.set(...hexToRgb01(stack.skin));
    uniforms.uBase.value = stack.baseTexture;
    uniforms.uHasBase.value = stack.hasBase && !stack.baseHidden ? 1 : 0;
    uniforms.uBrows.value = stack.browsTexture;
    uniforms.uHasBrows.value = stack.hasBrows ? 1 : 0;
    stack.layers.forEach((l, i) => {
      const cc = stack.previewsOff ? null : l.preview;
      uniforms[`uL${i}`].value = cc ? cc.texture : l.texture;
      uniforms[`uO${i}`].value = cc ? 1 : l.visible ? l.opacity : 0;
      uniforms[`uM${i}`].value = cc ? cc.method : l.method;
    });
  };

  return { material, sync };
}
