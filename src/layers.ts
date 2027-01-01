import * as THREE from 'three';
import type { CompositionMethod } from './blendModes';
import type { Img } from './ripper/textures';
import { DEFAULT_SKIN, LAYER_DEFS, setDetail, TEX_H, TEX_W, type LayerDef, type LayerId } from './config';

type Rect = { x: number; y: number; w: number; h: number };

/** Most sub-layers one category can hold. */
export const MAX_SUBS = 4;

/** One paintable sheet inside a category. Sheets stack normally (top over bottom). */
export interface SubLayer {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  visible: boolean;
  opacity: number;
}

/**
 * A makeup category (Lipstick, Blush...). It exports as one CAS item and is
 * blended onto the skin with one in-game blend, so its sub-layers are first
 * flattened into `canvas`, which is what the 3D view and the exporter read.
 * Paint goes into the selected sub-layer, never into `canvas` directly.
 */
export interface Layer extends LayerDef {
  /** The flattened result of `subs`. Read-only for everything but LayerStack. */
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  texture: THREE.CanvasTexture;
  visible: boolean;
  /** Intensity of the whole category. */
  opacity: number;
  /** Bottom first. Always at least one. */
  subs: SubLayer[];
  /** Index into `subs` of the sheet being painted. */
  active: number;
  /** Installed CC tried on in this category: shown instead of `canvas`, never exported. */
  preview: { texture: THREE.Texture; method: CompositionMethod } | null;
  /** Area of `canvas` waiting to be re-flattened, or null if up to date. */
  dirty: Rect | null;
}

/** The sheet painting goes into, made full size the first time it's needed. */
export function paintTarget(l: Layer): SubLayer {
  const sub = l.subs[l.active];
  if (sub.canvas.width !== TEX_W) Object.assign(sub.canvas, { width: TEX_W, height: TEX_H });
  return sub;
}
const isBlank = (c: HTMLCanvasElement) => c.width === 1;

export function newSub(): SubLayer {
  const [canvas, ctx] = makeCanvas();
  return { canvas, ctx, visible: true, opacity: 1 };
}

const union = (a: Rect | null, b: Rect): Rect => {
  if (!a) return { ...b };
  const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
};

function makeCanvas(): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  // One pixel until something is painted: a full Fine sheet is 32 MB, and most
  // of the categories in a look stay empty. See paintTarget and flush.
  canvas.width = canvas.height = 1;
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

  /** The uploaded Sim's eyebrows: shown at the game's eyebrow sort layer, not paintable. */
  browsTexture: THREE.Texture = rawTexture(new THREE.DataTexture(new Uint8Array(4), 1, 1));
  hasBrows = false;
  /** How strongly those show: faint as a tracing guide, or 0 once your own brows replace them. */
  browsShown = 1;

  /** Hide tried-on CC for a moment (export thumbnails show only your work). */
  previewsOff = false;
  /** Told when painting on a layer takes its tried-on CC off. */
  onPreviewDropped: ((l: Layer) => void) | null = null;

  /** Skintone currently previewed on the head. */
  skin = DEFAULT_SKIN;

  private _flipY = true;

  constructor() {
    this.layers = LAYER_DEFS.map((def) => {
      const [canvas, ctx] = makeCanvas();
      const texture = rawTexture(new THREE.CanvasTexture(canvas)) as THREE.CanvasTexture;
      return { ...def, canvas, ctx, texture, visible: true, opacity: 1, subs: [newSub()], active: 0, preview: null, dirty: null };
    });
    this.baseTexture = rawTexture(new THREE.DataTexture(new Uint8Array(4), 1, 1));
    this.baseTexture.needsUpdate = true;
  }

  get(id: LayerId): Layer {
    const layer = this.layers.find((l) => l.id === id);
    if (!layer) throw new Error(`Unknown layer ${id}`);
    return layer;
  }

  /**
   * Mark (part of) a layer as changed. It's re-flattened and re-uploaded to the
   * GPU at the next flush(), once per frame, however many brush dabs landed.
   */
  markDirty(layer?: Layer, rect?: Rect | null): void {
    if (layer?.preview) {
      this.setPreview(layer, null);
      this.onPreviewDropped?.(layer);
    }
    for (const l of layer ? [layer] : this.layers) l.dirty = union(l.dirty, rect ?? { x: 0, y: 0, w: TEX_W, h: TEX_H });
  }

  /**
   * Sends one changed area to the GPU; returns false if it can't (then the
   * whole texture is sent). Set by the 3D view. WHY: a Fine sheet is 32 MB, far
   * too much to send again for every frame of a brush stroke.
   */
  uploadArea: ((l: Layer, r: Rect) => boolean) | null = null;

  /** Change the painting detail (1 = standard, 2 = Fine), keeping what's painted. Undo history must be cleared. */
  resize(scale: 1 | 2): void {
    setDetail(scale);
    for (const l of this.layers) {
      for (const s of l.subs) {
        if (isBlank(s.canvas)) continue;
        const old = Object.assign(document.createElement('canvas'), { width: s.canvas.width, height: s.canvas.height });
        old.getContext('2d')!.drawImage(s.canvas, 0, 0);
        Object.assign(s.canvas, { width: TEX_W, height: TEX_H });
        s.ctx.imageSmoothingQuality = 'high';
        s.ctx.drawImage(old, 0, 0, TEX_W, TEX_H);
      }
      l.dirty = { x: 0, y: 0, w: TEX_W, h: TEX_H };
    }
  }

  /**
   * Flatten every changed layer's sub-layers into its canvas. Called each frame,
   * and before anything reads `layer.canvas` (export, paint checks).
   * WHY only the dirty rectangle: a brush stroke touches a few hundred pixels
   * square; re-blending 4 full 1024x2048 sheets per frame would stutter.
   */
  flush(): void {
    for (const l of this.layers) {
      const r = l.dirty;
      if (!r) continue;
      l.dirty = null;
      if (l.canvas.width !== TEX_W) {
        if (l.subs.every((s) => isBlank(s.canvas))) continue;
        Object.assign(l.canvas, { width: TEX_W, height: TEX_H });
        l.texture.dispose(); // GPU textures can't change size in place
      }
      const x = Math.max(0, Math.floor(r.x)), y = Math.max(0, Math.floor(r.y));
      const w = Math.min(TEX_W, Math.ceil(r.x + r.w)) - x, h = Math.min(TEX_H, Math.ceil(r.y + r.h)) - y;
      if (w <= 0 || h <= 0) continue;
      l.ctx.clearRect(x, y, w, h);
      for (const s of l.subs) {
        if (!s.visible || s.opacity <= 0 || isBlank(s.canvas)) continue;
        l.ctx.globalAlpha = s.opacity;
        l.ctx.drawImage(s.canvas, x, y, w, h, x, y, w, h);
      }
      l.ctx.globalAlpha = 1;
      if (!this.uploadArea?.(l, { x, y, w, h })) l.texture.needsUpdate = true;
    }
  }

  /** Whether UV v = 0 is the bottom (OBJ) or top (glTF) of the image. See HeadScene.setModel. */
  get flipY(): boolean {
    return this._flipY;
  }

  set flipY(v: boolean) {
    this._flipY = v;
    for (const t of [this.baseTexture, this.browsTexture, ...this.layers.flatMap((l) => [l.texture, ...(l.preview ? [l.preview.texture] : [])])]) {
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
  setBrows(image: ImageBitmap | HTMLCanvasElement | null): void {
    this.browsTexture.dispose();
    this.hasBrows = !!image;
    if (image) {
      const canvas = document.createElement('canvas');
      canvas.width = image.width;
      canvas.height = image.height;
      canvas.getContext('2d')!.drawImage(image, 0, 0); // canvas, not bitmap: see setBase
      this.browsTexture = rawTexture(new THREE.CanvasTexture(canvas));
    } else this.browsTexture = rawTexture(new THREE.DataTexture(new Uint8Array(4), 1, 1));
    this.browsTexture.flipY = this._flipY;
    this.browsTexture.needsUpdate = true;
  }

  /** Wear a CC texture in a category (null = back to your own paint). */
  setPreview(layer: Layer, img: Img | null, method: CompositionMethod = 0): void {
    layer.preview?.texture.dispose();
    layer.preview = null;
    if (!img) return;
    const canvas = document.createElement('canvas');
    canvas.width = img.width;
    canvas.height = img.height;
    canvas.getContext('2d')!.putImageData(new ImageData(img.rgba as Uint8ClampedArray<ArrayBuffer>, img.width, img.height), 0, 0);
    const texture = rawTexture(new THREE.CanvasTexture(canvas));
    texture.flipY = this._flipY;
    layer.preview = { texture, method };
  }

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
