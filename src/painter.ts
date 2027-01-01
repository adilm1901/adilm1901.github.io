import * as THREE from 'three';
import { beautyMark, blendDab, DirtyRect, scatter, stamp, type BrushSettings } from './brush';
import { TEX_H, TEX_SCALE, TEX_W } from './config';
import { drawStrand, type Px } from './hair';
import type { History } from './history';
import { paintTarget, type Layer, type LayerStack } from './layers';
import type { HeadScene } from './scene';

/**
 * Three's raycaster also hits hidden meshes, so skip any hit whose object (or
 * a parent) is hidden: hiding hair should let you paint the forehead under it.
 */
function firstVisible(hits: THREE.Intersection[]): THREE.Intersection | undefined {
  return hits.find((h) => {
    for (let o: THREE.Object3D | null = h.object; o; o = o.parent) if (!o.visible) return false;
    return true;
  });
}

/**
 * Dab every `SPACING * radius` pixels along a stroke. Lower = smoother, slower.
 * Freckles space dabs much wider so dot density per area stays roughly
 * constant instead of piling up wherever the stroke overlaps itself.
 */
const SPACING = { brush: 0.2, freckles: 0.8, mark: 1, blend: 0.25, strand: 0 } as const;
/**
 * If two consecutive hits are further apart than this (in radii) in texture
 * space, we assume the brush crossed a UV seam and don't draw a connecting line
 * (which would smear paint across unrelated parts of the atlas).
 */
const SEAM_JUMP = 6;

/**
 * Where the eyeballs sit in the Sims 4 CAS texture layout (U, V from the top-left,
 * 0..1). Measured from the eye-bone-weighted triangles of base-game and CC heads,
 * child to elder: all 312 eyeball triangles land here and no skin triangle does.
 * Paint there would colour the irises and whites in game, so the brush skips it.
 */
const EYEBALL_UV = { u0: 0.002, v0: 0.25, u1: 0.098, v1: 0.3 };

/**
 * Turns pointer input into paint: screen -> ray -> mesh hit -> UV -> canvas pixel.
 */
export class Painter {
  brush: BrushSettings = {
    tool: 'brush',
    color: '#b0303c',
    size: 18,
    hardness: 0.3,
    flow: 0.35,
    erase: false,
    density: 6,
    dotSize: 2.5,
    variation: 0.6,
    diffuse: 0.5,
  };
  mirror = true;
  /**
   * Stroke smoothing (stabiliser), 0..1. The brush trails behind the pointer
   * like it's on a short elastic, which irons out hand wobble for clean
   * liner flicks and lip lines. 0 = off (brush exactly under the pointer).
   */
  smoothing = 0;
  /** The smoothed brush position, in client pixels. */
  private smooth = { x: 0, y: 0 };
  activeLayer: Layer;
  /** Set while another mode (lashes) owns the pointer. */
  paused = false;

  /** Fingers on the canvas: a second one means pinch, not paint. */
  private readonly fingers = new Set<number>();
  private pointerId: number | null = null;
  private readonly raycaster = new THREE.Raycaster();
  private readonly ndc = new THREE.Vector2();
  private readonly rect = new DirtyRect();
  /** Last stamped pixel per stroke "side", so main and mirror strokes interpolate independently. */
  private last: { main: Px | null; mirror: Px | null } = { main: null, mirror: null };
  /** "One hair": the path so far on each side, and the area it covered when last drawn. */
  private strand: { main: Px[]; mirror: Px[] } = { main: [], mirror: [] };
  /** Beauty marks place one mark per click, not a trail. */
  private placedMark = false;

  private readonly view: HeadScene;
  private readonly stack: LayerStack;
  private readonly history: History;

  constructor(view: HeadScene, stack: LayerStack, history: History) {
    this.view = view;
    this.stack = stack;
    this.history = history;
    this.activeLayer = stack.layers[0];
    const el = view.renderer.domElement;
    el.addEventListener('pointerdown', this.onDown);
    el.addEventListener('pointermove', this.onMove);
    el.addEventListener('pointerup', this.onUp);
    el.addEventListener('pointercancel', this.onUp);
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  private onDown = (e: PointerEvent): void => {
    if (e.pointerType === 'touch') {
      this.fingers.add(e.pointerId);
      if (this.fingers.size > 1) return this.cancelStroke();
    }
    // A press off the head moves the view instead (see main.ts), so it never starts a stroke.
    if (e.button !== 0 || this.pointerId !== null || this.paused || !this.overHead(e.clientX, e.clientY)) return;
    this.pointerId = e.pointerId;
    (e.target as Element).setPointerCapture(e.pointerId);
    this.rect.reset();
    this.last = { main: null, mirror: null };
    this.strand = { main: [], mirror: [] };
    this.placedMark = false;
    this.history.begin(this.activeLayer);
    this.smooth = { x: e.clientX, y: e.clientY };
    this.paintAt(e.clientX, e.clientY, e);
  };

  private onMove = (e: PointerEvent): void => {
    if (e.pointerId !== this.pointerId) return;
    // Coalesced events recover the samples the browser merged between frames,
    // so fast strokes stay smooth instead of becoming polylines.
    const events = e.getCoalescedEvents?.() ?? [];
    for (const ce of events.length ? events : [e]) {
      // Exponential smoothing: move a fraction of the way towards the pointer each sample.
      const follow = 1 - Math.min(this.smoothing, 0.95) * 0.93;
      this.smooth.x += (ce.clientX - this.smooth.x) * follow;
      this.smooth.y += (ce.clientY - this.smooth.y) * follow;
      this.paintAt(this.smooth.x, this.smooth.y, ce);
    }
  };

  /** The first finger of a pinch leaves a dab before the second lands: take it back. */
  private cancelStroke(): void {
    if (this.pointerId === null) return;
    this.pointerId = null;
    this.history.cancel();
    this.stack.markDirty(this.activeLayer, this.rect.clamp(TEX_W, TEX_H));
  }

  private onUp = (e: PointerEvent): void => {
    this.fingers.delete(e.pointerId);
    if (e.pointerId !== this.pointerId) return;
    this.pointerId = null;
    this.history.commit(this.rect.clamp(TEX_W, TEX_H));
  };

  private paintAt(clientX: number, clientY: number, e: PointerEvent): void {
    if (this.brush.tool === 'mark' && !this.brush.erase && this.placedMark) return;
    const hit = this.hitAt(clientX, clientY);

    if (!hit?.uv || this.onEyeball(hit.uv)) {
      // Brush left the mesh: break the stroke so re-entering doesn't draw a line.
      this.last = { main: null, mirror: null };
      return;
    }

    // Pen pressure scales size; mouse reports a constant 0.5, so ignore it.
    const pressure = e.pointerType === 'pen' ? Math.max(e.pressure, 0.1) : 1;
    const radius = this.brush.size * pressure * TEX_SCALE;

    this.strokeTo('main', hit.uv, radius);
    if (this.mirror) {
      const uv = this.mirrorUV(hit);
      if (uv && !this.onEyeball(uv)) this.strokeTo('mirror', uv, radius);
      else this.last.mirror = null;
    }
    this.placedMark = true;
    this.stack.markDirty(this.activeLayer, this.rect.clamp(TEX_W, TEX_H));
  }

  /**
   * WHY mirror in world space, not UV space: the head's UV islands aren't
   * guaranteed to be symmetric (the Sims atlas packs left/right differently in
   * places). The *geometry* is symmetric, so we reflect the 3D hit point across
   * x = 0 and fire a new ray at it, then use whatever UV lives there.
   */
  private mirrorUV(hit: THREE.Intersection): THREE.Vector2 | null {
    if (!hit.face) return null;
    const p = hit.point.clone();
    p.x = -p.x;
    const normal = hit.face.normal
      .clone()
      .applyMatrix3(new THREE.Matrix3().getNormalMatrix(hit.object.matrixWorld))
      .normalize();
    normal.x = -normal.x;

    // Shoot back at the surface from just outside it, along the mirrored normal.
    const origin = p.clone().addScaledVector(normal, 0.3);
    this.raycaster.set(origin, normal.clone().negate());
    const mhit = firstVisible(this.raycaster.intersectObject(this.view.head, true));
    // Reject hits that landed somewhere else (e.g. the model isn't quite symmetric here).
    if (!mhit?.uv || mhit.point.distanceTo(p) > 0.05) return null;
    return mhit.uv;
  }

  /** True if this UV is on an eyeball of a real Sims head (never on the built-in head). */
  private onEyeball(uv: THREE.Vector2): boolean {
    if (this.view.isPlaceholder) return false;
    const p = this.uvToPx(uv);
    const u = p.x / TEX_W;
    const v = p.y / TEX_H;
    return u > EYEBALL_UV.u0 && u < EYEBALL_UV.u1 && v > EYEBALL_UV.v0 && v < EYEBALL_UV.v1;
  }

  private uvToPx(uv: THREE.Vector2): Px {
    // Must agree with how the texture is sampled; see HeadScene.setModel.
    const v = this.stack.flipY ? 1 - uv.y : uv.y;
    return { x: uv.x * TEX_W, y: v * TEX_H };
  }

  /** "One hair": redraw the whole hair each time, so its taper always runs from root to tip. */
  private strandTo(side: 'main' | 'mirror', ctx: CanvasRenderingContext2D, to: Px, radius: number): void {
    const path = this.strand[side];
    const last = path.at(-1);
    if (last && Math.hypot(to.x - last.x, to.y - last.y) < 1) return;
    if (last && Math.hypot(to.x - last.x, to.y - last.y) > 120 * TEX_SCALE) return; // crossed a cut in the layout
    path.push(to);
    this.rect.add(to.x, to.y, radius + 3);
    this.history.restore(this.rect.clamp(TEX_W, TEX_H));
    for (const p of [this.strand.main, this.strand.mirror]) drawStrand(ctx, p, radius * 2, this.brush.color, Math.min(1, this.brush.flow + 0.3));
  }

  private strokeTo(side: 'main' | 'mirror', uv: THREE.Vector2, radius: number): void {
    const to = this.uvToPx(uv);
    const hair = this.brush.erase ? null : this.brush.tool;
    if (hair === 'strand') return this.strandTo(side, paintTarget(this.activeLayer).ctx, to, radius);
    const from = this.last[side];
    const ctx = paintTarget(this.activeLayer).ctx;

    if (from) {
      const dist = Math.hypot(to.x - from.x, to.y - from.y);
      if (dist > radius * SEAM_JUMP) {
        this.dab(ctx, to, radius);
      } else {
        // Fill the gap with evenly spaced dabs (skip i = 0: already stamped last time).
        const step = Math.max(1, radius * (this.brush.erase ? SPACING.brush : SPACING[this.brush.tool]));
        const n = Math.floor(dist / step);
        for (let i = 1; i <= n; i++) {
          const t = (i * step) / dist;
          this.dab(ctx, { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t }, radius);
        }
        // Only advance `last` to where we actually stamped, so spacing stays even.
        if (n === 0) return;
        const t = (n * step) / dist;
        this.last[side] = { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t };
        return;
      }
    } else {
      this.dab(ctx, to, radius);
    }
    this.last[side] = to;
  }

  private dab(ctx: CanvasRenderingContext2D, p: Px, radius: number): void {
    const b = { ...this.brush, dotSize: this.brush.dotSize * TEX_SCALE };
    // The eraser always behaves like a plain soft brush, whatever tool is selected.
    if (b.tool === 'freckles' && !b.erase) return scatter(ctx, p.x, p.y, radius, b, this.rect);
    if (b.tool === 'mark' && !b.erase) return beautyMark(ctx, p.x, p.y, radius, b, this.rect);
    if (b.tool === 'blend' && !b.erase) return blendDab(ctx, p.x, p.y, radius, b, this.rect);
    stamp(ctx, p.x, p.y, radius, b);
    this.rect.add(p.x, p.y, radius);
  }

  /** Whether this screen position is on the head (eyes included). */
  overHead(clientX: number, clientY: number): boolean {
    return !!this.hitAt(clientX, clientY);
  }

  private hitAt(clientX: number, clientY: number): THREE.Intersection | undefined {
    const bounds = this.view.renderer.domElement.getBoundingClientRect();
    this.ndc.set(((clientX - bounds.left) / bounds.width) * 2 - 1, -((clientY - bounds.top) / bounds.height) * 2 + 1);
    this.raycaster.setFromCamera(this.ndc, this.view.camera);
    return firstVisible(this.raycaster.intersectObject(this.view.head, true));
  }

  /**
   * Brush radius in *screen* pixels at this pointer position, for the ring
   * cursor (null if the pointer isn't over the head).
   *
   * WHY measure it: brush size is in texture pixels, but how big a texture
   * pixel looks depends on zoom and on how the UVs stretch at that spot. We
   * sample the UV 6 screen px to the side and see how many texels that spans,
   * so the ring always matches what a dab will actually cover.
   */
  brushScreenRadius(clientX: number, clientY: number): number | null {
    const a = this.hitAt(clientX, clientY);
    const b = this.hitAt(clientX + 6, clientY);
    if (!a?.uv || this.onEyeball(a.uv)) return null; // no brush ring over the eyes either
    const size = this.brush.size * TEX_SCALE;
    if (!b?.uv) return this.brush.size; // at the silhouette edge: rough fallback
    const texels = Math.hypot((b.uv.x - a.uv.x) * TEX_W, (b.uv.y - a.uv.y) * TEX_H) / 6;
    return texels > 1e-4 ? Math.min(400, size / texels) : null;
  }

  /** The sheet pixel under a screen position and its mirror image (for the Move tool). */
  pick(clientX: number, clientY: number): { main: Px; mirror: Px | null } | null {
    const hit = this.hitAt(clientX, clientY);
    if (!hit?.uv) return null;
    const uv = this.mirrorUV(hit);
    return { main: this.uvToPx(hit.uv), mirror: uv && this.uvToPx(uv) };
  }

  /** Clear the active layer as one undoable step. */
  clearActive(): void {
    this.history.begin(this.activeLayer);
    paintTarget(this.activeLayer).ctx.clearRect(0, 0, TEX_W, TEX_H);
    this.history.commit({ x: 0, y: 0, w: TEX_W, h: TEX_H });
    this.stack.markDirty(this.activeLayer);
  }
}
