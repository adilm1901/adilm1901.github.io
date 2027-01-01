/**
 * Move tool: click a piece of paint (a brow, a freckle, a lip) and drag it
 * around the face, resize it or turn it. With Mirror on, the matching piece on
 * the other side follows. "Whole layer" picks up everything on the sheet.
 *
 * The picked pixels are lifted off once and redrawn from that copy on every
 * change, so nudging something twenty times doesn't blur it twenty times. The
 * whole move is one undo step.
 */
import { TEX_H, TEX_SCALE, TEX_W } from './config';
import { DirtyRect } from './brush';
import type { History } from './history';
import type { Px } from './hair';
import { paintTarget, type Layer, type LayerStack } from './layers';
import type { Painter } from './painter';

interface Piece {
  /** The lifted pixels and where they came from. */
  canvas: HTMLCanvasElement;
  x: number;
  y: number;
  cx: number;
  cy: number;
  dx: number;
  dy: number;
  /** +1, or -1 for the mirrored side (it turns the other way). */
  side: 1 | -1;
}
export interface Shape {
  size: number;
  width: number;
  turn: number;
}
const STILL: Shape = { size: 1, width: 1, turn: 0 };

/** Paint is grouped on a coarse grid; gaps up to REACH cells still count as one piece (loose brow hairs). */
const REACH = 3;

export class Mover {
  active = false;
  scope: 'piece' | 'layer' = 'piece';
  shape: Shape = { ...STILL };
  onChange: () => void = () => {};
  /** Said to the user when a click finds nothing. */
  note = '';

  private pieces: Piece[] = [];
  private rest: HTMLCanvasElement | null = null;
  private layer: Layer | null = null;
  private moved = false;
  private readonly total = new DirtyRect();
  private drawn: DirtyRect | null = null;
  private drag: { id: number; main: Px; mirror: Px | null; from: { dx: number; dy: number }[] } | null = null;
  private readonly fingers = new Set<number>();
  private readonly painter: Painter;
  private readonly stack: LayerStack;
  private readonly history: History;

  constructor(el: HTMLElement, painter: Painter, stack: LayerStack, history: History) {
    this.painter = painter;
    this.stack = stack;
    this.history = history;
    el.addEventListener('pointerdown', this.onDown);
    el.addEventListener('pointermove', this.onMove);
    for (const type of ['pointerup', 'pointercancel'] as const) el.addEventListener(type, this.onUp);
  }

  get selected(): boolean {
    return this.pieces.length > 0;
  }
  get sides(): number {
    return this.pieces.length;
  }

  private onDown = (e: PointerEvent): void => {
    if (e.pointerType === 'touch') this.fingers.add(e.pointerId);
    if (this.fingers.size > 1) return void (this.drag = null); // a pinch
    if (!this.active || e.button !== 0) return;
    const at = this.painter.pick(e.clientX, e.clientY);
    if (!at) return;
    if (!this.pieces.some((p) => this.inside(p, at.main))) {
      this.finish();
      this.pickUp(at.main, at.mirror);
    }
    if (!this.selected) return;
    // Grabbing the mirrored piece steers it directly; the other one follows.
    (e.target as Element).setPointerCapture(e.pointerId);
    this.drag = { id: e.pointerId, main: at.main, mirror: at.mirror, from: this.pieces.map(({ dx, dy }) => ({ dx, dy })) };
    this.steer = this.pieces.findIndex((p) => this.inside(p, at.main));
    if (this.steer < 0) this.steer = 0;
  };
  private steer = 0;

  private onMove = (e: PointerEvent): void => {
    const d = this.drag;
    if (!d || e.pointerId !== d.id) return;
    const at = this.painter.pick(e.clientX, e.clientY);
    if (!at) return;
    const step = { x: at.main.x - d.main.x, y: at.main.y - d.main.y };
    if (Math.hypot(step.x, step.y) > 500 * TEX_SCALE) return; // jumped across a cut in the layout
    this.pieces.forEach((p, i) => {
      const lead = i === this.steer;
      const s = lead ? step : d.mirror && at.mirror ? { x: at.mirror.x - d.mirror.x, y: at.mirror.y - d.mirror.y } : { x: -step.x, y: step.y };
      p.dx = d.from[i].dx + s.x;
      p.dy = d.from[i].dy + s.y;
    });
    this.redraw();
  };

  private onUp = (e: PointerEvent): void => {
    this.fingers.delete(e.pointerId);
    if (this.drag?.id === e.pointerId) this.drag = null;
  };

  /** Fine steps for the arrow keys, in standard-size pixels. */
  nudge(x: number, y: number): void {
    for (const p of this.pieces) {
      p.dx += x * p.side * TEX_SCALE;
      p.dy += y * TEX_SCALE;
    }
    this.redraw();
  }

  setShape(shape: Partial<Shape>): void {
    Object.assign(this.shape, shape);
    if (this.selected) this.redraw();
  }

  /** Is this spot on the piece, where it is now (its box, with a little margin)? */
  private inside(p: Piece, at: Px): boolean {
    const { hx, hy, cos, sin } = this.box(p);
    const x = at.x - p.cx - p.dx, y = at.y - p.cy - p.dy;
    const m = 6 * TEX_SCALE;
    return Math.abs(x * cos + y * sin) < hx + m && Math.abs(-x * sin + y * cos) < hy + m;
  }

  private box(p: Piece) {
    const a = this.shape.turn * p.side;
    return { hx: (p.canvas.width / 2) * this.shape.size * this.shape.width, hy: (p.canvas.height / 2) * this.shape.size, cos: Math.cos(a), sin: Math.sin(a) };
  }

  /** Boxes for the outline the skin shader draws: centre, half size, rotation (0..1 of the sheet). */
  get boxes(): { cx: number; cy: number; hx: number; hy: number; cos: number; sin: number }[] {
    const pad = 4 * TEX_SCALE;
    return this.pieces.map((p) => {
      const b = this.box(p);
      return { cx: p.cx + p.dx, cy: p.cy + p.dy, hx: b.hx + pad, hy: b.hy + pad, cos: b.cos, sin: b.sin };
    });
  }

  /** Lift the paint under `main` (and its mirror image) off the sheet. */
  private pickUp(main: Px, mirror: Px | null): void {
    const layer = this.painter.activeLayer;
    const sub = paintTarget(layer);
    const full = sub.ctx.getImageData(0, 0, TEX_W, TEX_H);
    const cell = 2 * TEX_SCALE;
    const gw = Math.ceil(TEX_W / cell), gh = Math.ceil(TEX_H / cell);
    const grid = new Uint8Array(gw * gh); // 1 = has paint, 2+ = belongs to piece n-2
    const px = new Uint32Array(full.data.buffer);
    for (let y = 0; y < TEX_H; y++) {
      const row = Math.floor(y / cell) * gw;
      for (let x = 0, i = y * TEX_W; x < TEX_W; x++, i++) if (px[i] >>> 24) grid[row + Math.floor(x / cell)] = 1;
    }
    const both = this.painter.mirror && mirror;
    const sides: { mark: number; side: 1 | -1 }[] = [];
    if (this.scope === 'layer') {
      const near = (cx: number, cy: number, p: Px) => (cx * cell - p.x) ** 2 + (cy * cell - p.y) ** 2;
      const has = [false, false];
      for (let y = 0, i = 0; y < gh; y++)
        for (let x = 0; x < gw; x++, i++) {
          if (!grid[i]) continue;
          const other = both && near(x, y, mirror) < near(x, y, main) ? 1 : 0;
          grid[i] = 2 + other;
          has[other] = true;
        }
      if (has[0]) sides.push({ mark: 2, side: 1 });
      if (has[1]) sides.push({ mark: 3, side: -1 });
    } else {
      if (this.flood(grid, gw, gh, main, cell, 2)) sides.push({ mark: 2, side: 1 });
      if (both && sides.length && this.flood(grid, gw, gh, mirror, cell, 3)) sides.push({ mark: 3, side: -1 });
    }
    if (!sides.length) {
      this.note = 'No paint there. Click right on something you’ve painted.';
      return this.onChange();
    }
    this.note = '';
    this.shape = { ...STILL };
    this.pieces = sides.map(({ mark, side }) => this.lift(full, grid, gw, cell, mark, side));
    this.rest = Object.assign(document.createElement('canvas'), { width: TEX_W, height: TEX_H });
    this.rest.getContext('2d', { willReadFrequently: true })!.putImageData(full, 0, 0);
    this.history.begin(layer);
    this.layer = layer;
    this.moved = false;
    this.total.reset();
    this.drawn = null;
    this.onChange();
  }

  /** Mark every painted cell reachable from `at`, hopping small gaps. False if there's no paint close by. */
  private flood(grid: Uint8Array, gw: number, gh: number, at: Px, cell: number, mark: number): boolean {
    const cx = Math.floor(at.x / cell), cy = Math.floor(at.y / cell);
    let start = -1, best = 82;
    for (let y = -9; y <= 9; y++)
      for (let x = -9; x <= 9; x++) {
        const gx = cx + x, gy = cy + y, d = x * x + y * y;
        if (gx >= 0 && gy >= 0 && gx < gw && gy < gh && d < best && grid[gy * gw + gx] === 1) (start = gy * gw + gx), (best = d);
      }
    if (start < 0) return false;
    const todo = [start];
    grid[start] = mark;
    while (todo.length) {
      const i = todo.pop()!;
      const gx = i % gw, gy = (i / gw) | 0;
      for (let y = Math.max(0, gy - REACH); y <= Math.min(gh - 1, gy + REACH); y++)
        for (let x = Math.max(0, gx - REACH); x <= Math.min(gw - 1, gx + REACH); x++)
          if (grid[y * gw + x] === 1) {
            grid[y * gw + x] = mark;
            todo.push(y * gw + x);
          }
    }
    return true;
  }

  /** Cut the marked cells out of `full` into their own canvas. */
  private lift(full: ImageData, grid: Uint8Array, gw: number, cell: number, mark: number, side: 1 | -1): Piece {
    const box = new DirtyRect();
    for (let i = 0; i < grid.length; i++) if (grid[i] === mark) box.add((i % gw) * cell + cell / 2, ((i / gw) | 0) * cell + cell / 2, cell / 2);
    const x0 = box.minX, y0 = box.minY, w = Math.min(TEX_W, box.maxX) - x0, h = Math.min(TEX_H, box.maxY) - y0;
    const out = new ImageData(w, h);
    const from = new Uint32Array(full.data.buffer), to = new Uint32Array(out.data.buffer);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const X = x0 + x, Y = y0 + y;
        if (grid[Math.floor(Y / cell) * gw + Math.floor(X / cell)] !== mark) continue;
        to[y * w + x] = from[Y * TEX_W + X];
        from[Y * TEX_W + X] = 0;
      }
    const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h });
    canvas.getContext('2d')!.putImageData(out, 0, 0);
    return { canvas, x: x0, y: y0, cx: x0 + w / 2, cy: y0 + h / 2, dx: 0, dy: 0, side };
  }

  private redraw(erase = false): void {
    if (!this.layer || !this.rest) return;
    this.moved = true;
    const now = new DirtyRect();
    for (const p of this.pieces) {
      const b = this.box(p);
      const r = Math.hypot(b.hx, b.hy) + 2;
      now.add(p.cx + p.dx, p.cy + p.dy, r);
      now.add(p.cx, p.cy, Math.hypot(p.canvas.width, p.canvas.height) / 2 + 2);
    }
    const area = new DirtyRect();
    for (const d of [now, this.drawn]) if (d) for (const [x, y] of [[d.minX, d.minY], [d.maxX, d.maxY]]) area.add(x, y, 0);
    for (const [x, y] of [[now.minX, now.minY], [now.maxX, now.maxY]]) this.total.add(x, y, 0);
    this.drawn = now;
    const r = area.clamp(TEX_W, TEX_H);
    if (!r) return;
    const ctx = paintTarget(this.layer).ctx;
    ctx.clearRect(r.x, r.y, r.w, r.h);
    ctx.drawImage(this.rest, r.x, r.y, r.w, r.h, r.x, r.y, r.w, r.h);
    if (!erase)
      for (const p of this.pieces) {
        ctx.save();
        ctx.imageSmoothingQuality = 'high';
        ctx.translate(p.cx + p.dx, p.cy + p.dy);
        ctx.rotate(this.shape.turn * p.side);
        ctx.scale(this.shape.size * this.shape.width, this.shape.size);
        ctx.drawImage(p.canvas, p.x - p.cx, p.y - p.cy);
        ctx.restore();
      }
    this.stack.markDirty(this.layer, r);
  }

  /** Delete the picked paint. */
  remove(): void {
    if (!this.selected) return;
    this.redraw(true);
    this.finish();
  }

  /** Put the piece down where it is, as one undo step. Safe to call any time. */
  finish(): void {
    if (!this.selected) return;
    if (this.moved) this.history.commit(this.total.clamp(TEX_W, TEX_H));
    else this.history.drop();
    this.pieces = [];
    this.rest = null;
    this.layer = null;
    this.drag = null;
    this.shape = { ...STILL };
    this.onChange();
  }

  setActive(on: boolean): void {
    if (!on) this.finish();
    this.active = on;
    this.note = '';
    this.onChange();
  }
}
