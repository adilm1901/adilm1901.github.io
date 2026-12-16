import { TEX_H, TEX_W, UNDO_LIMIT } from './config';
import type { Layer } from './layers';

type Rect = { x: number; y: number; w: number; h: number };

interface Entry {
  layer: Layer;
  x: number;
  y: number;
  before: ImageData;
  after: ImageData;
}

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
 * Per-stroke undo/redo.
 *
 * WHY snapshot-then-crop: we don't know which pixels a stroke will touch until
 * it ends. So we grab the full layer at stroke start (one 8 MB read), then at
 * stroke end keep only the dirty rectangle's before/after pixels and drop the
 * full copy. A lipstick stroke then costs kilobytes in history, not 8 MB.
 * putImageData ignores blending, so restoring is exact (no alpha drift).
 */
export class History {
  private undoStack: Entry[] = [];
  private redoStack: Entry[] = [];
  private pending: { layer: Layer; full: ImageData } | null = null;

  begin(layer: Layer): void {
    this.pending = { layer, full: layer.ctx.getImageData(0, 0, TEX_W, TEX_H) };
  }

  commit(rect: Rect | null): void {
    const p = this.pending;
    this.pending = null;
    if (!p || !rect) return;
    this.undoStack.push({
      layer: p.layer,
      x: rect.x,
      y: rect.y,
      before: crop(p.full, rect),
      after: p.layer.ctx.getImageData(rect.x, rect.y, rect.w, rect.h),
    });
    if (this.undoStack.length > UNDO_LIMIT) this.undoStack.shift();
    this.redoStack = [];
  }

  /** Returns the layer that changed, or null if there was nothing to undo. */
  undo(): Layer | null {
    const e = this.undoStack.pop();
    if (!e) return null;
    e.layer.ctx.putImageData(e.before, e.x, e.y);
    this.redoStack.push(e);
    return e.layer;
  }

  redo(): Layer | null {
    const e = this.redoStack.pop();
    if (!e) return null;
    e.layer.ctx.putImageData(e.after, e.x, e.y);
    this.undoStack.push(e);
    return e.layer;
  }
}
