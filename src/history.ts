import { TEX_H, TEX_W, UNDO_LIMIT } from './config';
import { paintTarget, type Layer, type SubLayer } from './layers';

type Rect = { x: number; y: number; w: number; h: number };

/** A stroke: the changed rectangle of one sub-layer, before and after. */
interface StrokeEntry {
  kind: 'stroke';
  layer: Layer;
  sub: SubLayer;
  x: number;
  y: number;
  before: ImageData;
  after: ImageData;
}

/** Sub-layer list changes (add, delete, merge): the whole list, before and after. */
interface ListEntry {
  kind: 'list';
  layer: Layer;
  before: { subs: SubLayer[]; active: number };
  after: { subs: SubLayer[]; active: number };
}

type Entry = StrokeEntry | ListEntry;

/** Copy a sub-rectangle out of a full-canvas ImageData. */
function crop(full: ImageData, r: Rect): ImageData {
  const out = new ImageData(r.w, r.h);
  for (let row = 0; row < r.h; row++) {
    const start = ((r.y + row) * full.width + r.x) * 4;
    out.data.set(full.data.subarray(start, start + r.w * 4), row * r.w * 4);
  }
  return out;
}

/**
 * Undo/redo for strokes and sub-layer changes.
 *
 * WHY snapshot-then-crop for strokes: we don't know which pixels a stroke will
 * touch until it ends. So we grab the whole sheet at stroke start (one 8 MB
 * read), then at stroke end keep only the dirty rectangle's before/after
 * pixels. A lipstick stroke then costs kilobytes in history, not 8 MB.
 *
 * WHY list entries hold sheets, not pixels: merges never edit a sheet in place
 * (they paint into a fresh one), so undo just swaps the old list back in.
 */
export class History {
  private undoStack: Entry[] = [];
  private redoStack: Entry[] = [];
  private pending: { layer: Layer; sub: SubLayer; full: ImageData } | null = null;

  begin(layer: Layer): void {
    const sub = paintTarget(layer);
    this.pending = { layer, sub, full: sub.ctx.getImageData(0, 0, TEX_W, TEX_H) };
  }

  commit(rect: Rect | null): void {
    const p = this.pending;
    this.pending = null;
    if (!p || !rect) return;
    this.push({
      kind: 'stroke',
      layer: p.layer,
      sub: p.sub,
      x: rect.x,
      y: rect.y,
      before: crop(p.full, rect),
      after: p.sub.ctx.getImageData(rect.x, rect.y, rect.w, rect.h),
    });
  }

  /** Put the sheet back as it was at begin(): the press turned out not to be a stroke. */
  cancel(): void {
    this.pending?.sub.ctx.putImageData(this.pending.full, 0, 0);
    this.pending = null;
  }

  /** Record a sub-layer list change that has already been applied to `layer`. */
  list(layer: Layer, before: { subs: SubLayer[]; active: number }): void {
    this.push({ kind: 'list', layer, before, after: { subs: [...layer.subs], active: layer.active } });
  }

  private push(e: Entry): void {
    this.undoStack.push(e);
    if (this.undoStack.length > UNDO_LIMIT) this.undoStack.shift();
    this.redoStack = [];
  }

  /** Returns the layer that changed, or null if there was nothing to undo. */
  undo(): Layer | null {
    const e = this.undoStack.pop();
    if (!e) return null;
    this.apply(e, 'before');
    this.redoStack.push(e);
    return e.layer;
  }

  redo(): Layer | null {
    const e = this.redoStack.pop();
    if (!e) return null;
    this.apply(e, 'after');
    this.undoStack.push(e);
    return e.layer;
  }

  private apply(e: Entry, side: 'before' | 'after'): void {
    if (e.kind === 'stroke') e.sub.ctx.putImageData(e[side], e.x, e.y);
    else {
      e.layer.subs = [...e[side].subs];
      e.layer.active = e[side].active;
    }
  }
}
