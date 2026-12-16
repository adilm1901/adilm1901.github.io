import * as THREE from 'three';
import type { LayerStack } from './layers';
import { BLEND_GLSL } from './blendModes';
import { hexToRgb01 } from './skintone';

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
  };
  stack.layers.forEach((l, i) => {
    uniforms[`uL${i}`] = { value: l.texture };
    uniforms[`uO${i}`] = { value: 1 }; // opacity (0 when hidden)
    uniforms[`uM${i}`] = { value: l.method }; // in-game CompositionMethod
  });

  // Setting `map` only makes Three define USE_MAP and pass the vMapUv varying.
  const material = new THREE.MeshStandardMaterial({ map: stack.layers[0].texture, roughness: 0.75, metalness: 0 });

  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    const n = stack.layers.length;
    const decls = [
      'uniform vec3 uSkin; uniform sampler2D uBase; uniform float uHasBase;',
      ...stack.layers.map((_, i) => `uniform sampler2D uL${i}; uniform float uO${i}; uniform float uM${i};`),
      BLEND_GLSL,
      /* glsl */ `
      vec3 srgbToLinear(vec3 c) { return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }`,
    ].join('\n');

    const body = [
      'vec3 col = uSkin;',
      'vec4 bt = texture2D(uBase, vMapUv);',
      'col = mix(col, bt.rgb, bt.a * uHasBase);',
      ...Array.from({ length: n }, (_, i) => `col = blendLayer(col, texture2D(uL${i}, vMapUv), uO${i}, uM${i});`),
      'diffuseColor.rgb *= srgbToLinear(col);',
    ].join('\n');

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${decls}`)
      .replace('#include <map_fragment>', body);
  };

  /** Push layer/skin state into uniforms. Cheap; call every frame. */
  const sync = () => {
    uniforms.uSkin.value.set(...hexToRgb01(stack.skin));
    uniforms.uBase.value = stack.baseTexture;
    uniforms.uHasBase.value = stack.hasBase && !stack.baseHidden ? 1 : 0;
    stack.layers.forEach((l, i) => {
      uniforms[`uO${i}`].value = l.visible ? l.opacity : 0;
      uniforms[`uM${i}`].value = l.method;
    });
  };

  return { material, sync };
}
