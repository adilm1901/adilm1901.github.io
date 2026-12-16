import * as THREE from 'three';
import { DEFAULT_SKIN, LAYER_DEFS, TEX_H, TEX_W, type LayerDef, type LayerId } from './config';

export interface Layer extends LayerDef {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  texture: THREE.CanvasTexture;
  visible: boolean;
  opacity: number;
}

function makeCanvas(): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = TEX_W;
  canvas.height = TEX_H;
  // willReadFrequently keeps the canvas in CPU memory: the Blend tool and undo
  // read pixels back constantly, which is very slow from a GPU canvas.
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('2D canvas not supported');
  return [canvas, ctx];
}

/**
 * WHY NoColorSpace: the skin shader does its blending (the in-game blend
 * mode emulations) on raw sRGB values, the same space the
 * PNGs are exported in and, as far as we know, the space the game blends in.
 * The shader converts to linear itself at the very end.
 */
function rawTexture(t: THREE.Texture): THREE.Texture {
  t.colorSpace = THREE.NoColorSpace;
  t.anisotropy = 8;
  return t;
}

/**
 * One transparent canvas + GPU texture per layer. Compositing happens in the
 * head's shader (see skinMaterial.ts), not on the CPU.
 *
 * WHY GPU compositing: each layer's in-game blend mode needs per-pixel maths
 * against the skin underneath. Doing that in JS over 2M pixels x 8 layers on
 * every brush move would stutter; the fragment shader does it for free.
 */
export class LayerStack {
  readonly layers: Layer[];
  baseTexture: THREE.Texture;
  /** The skin image under the makeup, if any (kept so it can be saved). */
  baseCanvas: HTMLCanvasElement | null = null;
  hasBase = false;
  /** Hide the base image so the plain skin colour shows (skintone previews on a non-uploaded head). */
  baseHidden = false;

  /** Skintone currently previewed on the head. */
  skin = DEFAULT_SKIN;

  private _flipY = true;

  constructor() {
    this.layers = LAYER_DEFS.map((def) => {
      const [canvas, ctx] = makeCanvas();
      const texture = rawTexture(new THREE.CanvasTexture(canvas)) as THREE.CanvasTexture;
      return { ...def, canvas, ctx, texture, visible: true, opacity: 1 };
    });
    this.baseTexture = rawTexture(new THREE.DataTexture(new Uint8Array(4), 1, 1));
    this.baseTexture.needsUpdate = true;
  }

  get(id: LayerId): Layer {
    const layer = this.layers.find((l) => l.id === id);
    if (!layer) throw new Error(`Unknown layer ${id}`);
    return layer;
  }

  /** Re-upload a layer (or all layers) to the GPU on the next frame. */
  markDirty(layer?: Layer): void {
    for (const l of layer ? [layer] : this.layers) l.texture.needsUpdate = true;
  }

  /** Whether UV v = 0 is the bottom (OBJ) or top (glTF) of the image. See HeadScene.setModel. */
  get flipY(): boolean {
    return this._flipY;
  }

  set flipY(v: boolean) {
    this._flipY = v;
    for (const t of [this.baseTexture, ...this.layers.map((l) => l.texture)]) {
      t.flipY = v;
      t.needsUpdate = true;
    }
  }

  /**
   * Show an image (the Sim's skin) under the makeup.
   *
   * WHY copy into a canvas: WebGL ignores flipY for ImageBitmaps, so an
   * ImageBitmap base would render upside-down on OBJ/DAE models (whose UVs
   * need flipY). Canvases honour it.
   */
  setBase(image: ImageBitmap | HTMLCanvasElement | ImageData): void {
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const ctx = canvas.getContext('2d')!;
    if (image instanceof ImageData) ctx.putImageData(image, 0, 0);
    else ctx.drawImage(image, 0, 0);
    this.baseCanvas = canvas;
    this.baseTexture.dispose();
    this.baseTexture = rawTexture(new THREE.CanvasTexture(canvas));
    this.baseTexture.flipY = this._flipY;
    this.baseTexture.needsUpdate = true;
    this.hasBase = true;
    this.baseHidden = false;
  }
}
