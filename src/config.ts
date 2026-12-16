/**
 * Texture size of every layer canvas.
 *
 * WHY: each layer canvas is painted in the mesh's UV space, so it must have the
 * same size/aspect as the Sims 4 CAS texture atlas the head's UVs were authored
 * for. Otherwise the exported PNG won't line up in-game.
 *
 * TODO(Phase 0): confirm against a base-game makeup texture exported from
 * Sims 4 Studio (CAS atlas is commonly 1024x2048; HQ textures are 2x that).
 */
export const TEX_W = 1024;
export const TEX_H = 2048;

import type { CompositionMethod } from './blendModes';

export type Tool = 'brush' | 'freckles' | 'mark' | 'blend';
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
  { id: 'lipstick', name: 'Lipstick', group: 'makeup', tool: 'brush', method: 4 },
];

/** Preview skintones, light to deep (sRGB hex). */
export const SKINTONES = ['#f3d6c4', '#e2b593', '#c58c66', '#9c6646', '#6b412b', '#3d2418'];

/** Skintone shown when the app opens (a mid tone). */
export const DEFAULT_SKIN = SKINTONES[2];

/** Max undo steps. Entries store only the stroke's bounding box, so this is cheap. */
export const UNDO_LIMIT = 50;
