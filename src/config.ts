/**
 * Texture size of every layer canvas.
 *
 * WHY: each layer canvas is painted in the mesh's UV space, so it must have the
 * same size/aspect as the Sims 4 CAS texture atlas the head's UVs were authored
 * for. Otherwise the exported PNG won't line up in-game.
 *
 * Confirmed: EA's makeup textures are 1024x2048. That sheet covers the whole
 * body, so a brow gets only a narrow strip of it. "Fine" detail paints at twice
 * the size (2048x4096), which players with an HQ mod can use as is; for
 * everyone else the exporter scales it down.
 *
 * These are live values (they follow setDetail), so read them when you need
 * them instead of copying them. Brush sizes are in standard-size pixels:
 * multiply by TEX_SCALE.
 */
export const STANDARD_W = 1024;
export const STANDARD_H = 2048;
export let TEX_SCALE = 1;
export let TEX_W = STANDARD_W;
export let TEX_H = STANDARD_H;
export function setDetail(scale: 1 | 2): void {
  TEX_SCALE = scale;
  TEX_W = STANDARD_W * scale;
  TEX_H = STANDARD_H * scale;
}

import type { CompositionMethod } from './blendModes';

export type Tool = 'brush' | 'freckles' | 'mark' | 'blend' | 'strand';
export type LayerGroup = 'makeup' | 'details';
export type LayerId = string;

export interface LayerDef {
  id: LayerId;
  name: string;
  group: LayerGroup;
  /** Tool selected automatically when the user picks this layer. */
  tool: Tool;
  /**
   * In-game CompositionMethod this layer exports with (and previews as).
   * Defaults follow EA's own choices per category; the user can override.
   */
  method: CompositionMethod;
}

/**
 * Layers, bottom of the stack first. Each becomes its own CAS part on export.
 * Skin details sit under makeup, matching how they stack in-game.
 */
export const LAYER_DEFS: readonly LayerDef[] = [
  { id: 'freckles', name: 'Freckles', group: 'details', tool: 'freckles', method: 0 },
  { id: 'moles', name: 'Beauty marks', group: 'details', tool: 'mark', method: 0 },
  { id: 'skindetail', name: 'Skin detail', group: 'details', tool: 'brush', method: 3 },
  { id: 'facepaint', name: 'Face paint', group: 'makeup', tool: 'brush', method: 0 },
  { id: 'blush', name: 'Blush', group: 'makeup', tool: 'brush', method: 2 },
  { id: 'eyeshadow', name: 'Eyeshadow', group: 'makeup', tool: 'brush', method: 2 },
  { id: 'eyeliner', name: 'Eyeliner', group: 'makeup', tool: 'brush', method: 0 },
  { id: 'brows', name: 'Eyebrows', group: 'makeup', tool: 'strand', method: 0 },
  { id: 'lipstick', name: 'Lipstick', group: 'makeup', tool: 'brush', method: 4 },
];

/** Preview skintones, light to deep (sRGB hex). */
export const SKINTONES = ['#f3d6c4', '#e2b593', '#c58c66', '#9c6646', '#6b412b', '#3d2418'];

/** Skintone shown when the app opens (a mid tone). */
export const DEFAULT_SKIN = SKINTONES[2];

/** Max undo steps. Entries store only the stroke's bounding box, so this is cheap. */
export const UNDO_LIMIT = 50;
