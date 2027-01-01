import * as THREE from 'three';
import type { LayerStack } from './layers';
import { TEX_H, TEX_W } from './config';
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
export interface SelectionBox {
  cx: number;
  cy: number;
  hx: number;
  hy: number;
  cos: number;
  sin: number;
}

export function createSkinMaterial(stack: LayerStack, selection: () => SelectionBox[] = () => []): { material: THREE.MeshStandardMaterial; sync: () => void } {
  const vec = (hex: string) => new THREE.Vector3(...hexToRgb01(hex));
  const uniforms: Record<string, THREE.IUniform> = {
    uSkin: { value: vec(stack.skin) },
    uBase: { value: stack.baseTexture },
    uHasBase: { value: 0 },
    uBrows: { value: stack.browsTexture },
    uHasBrows: { value: 0 },
    // Outline around what the Move tool holds: centre + half size, then cos, sin, on/off.
    uSelBox: { value: [new THREE.Vector4(), new THREE.Vector4()] },
    uSelTurn: { value: [new THREE.Vector3(), new THREE.Vector3()] },
    uSheet: { value: new THREE.Vector3() }, // width, height, flipped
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
      'uniform vec3 uSkin; uniform sampler2D uBase; uniform float uHasBase; uniform sampler2D uBrows; uniform float uHasBrows; uniform vec4 uSelBox[2]; uniform vec3 uSelTurn[2]; uniform vec3 uSheet;',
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
      /* glsl */ `
      vec2 sheetPx = vec2(vMapUv.x, mix(vMapUv.y, 1.0 - vMapUv.y, uSheet.z)) * uSheet.xy;
      for (int i = 0; i < 2; i++) {
        if (uSelTurn[i].z < 0.5) continue;
        vec2 d = sheetPx - uSelBox[i].xy;
        vec2 q = vec2(d.x * uSelTurn[i].x + d.y * uSelTurn[i].y, -d.x * uSelTurn[i].y + d.y * uSelTurn[i].x);
        vec2 e = abs(q) - uSelBox[i].zw;
        float edge = max(e.x, e.y);
        float px = fwidth(sheetPx.x) + fwidth(sheetPx.y);
        float line = 1.0 - smoothstep(0.5, 1.1, abs(edge) / px);
        float dash = step(0.0, sin((e.x > e.y ? q.y : q.x) / px * 0.7));
        col = mix(col, mix(vec3(0.15, 0.19, 0.25), vec3(1.0), dash), line * 0.95);
      }`,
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
    const own = stack.get('brows');
    const worn = stack.previewsOff ? own.visible : !!own.preview;
    uniforms.uHasBrows.value = !stack.hasBrows || worn ? 0 : stack.previewsOff ? 1 : stack.browsShown;
    uniforms.uSheet.value.set(TEX_W, TEX_H, stack.flipY ? 1 : 0);
    for (let i = 0; i < 2; i++) {
      const b = stack.previewsOff ? undefined : selection()[i];
      uniforms.uSelTurn.value[i].set(b?.cos ?? 1, b?.sin ?? 0, b ? 1 : 0);
      if (b) uniforms.uSelBox.value[i].set(b.cx, b.cy, b.hx, b.hy);
    }
    stack.layers.forEach((l, i) => {
      const cc = stack.previewsOff ? null : l.preview;
      uniforms[`uL${i}`].value = cc ? cc.texture : l.texture;
      uniforms[`uO${i}`].value = cc ? 1 : l.visible ? l.opacity : 0;
      uniforms[`uM${i}`].value = cc ? cc.method : l.method;
    });
  };

  return { material, sync };
}
