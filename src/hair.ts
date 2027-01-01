/**
 * Single hair strokes for brows: tapered, drawn as filled shapes so
 * they stay crisp right down to a fine tip. Sizes are in sheet pixels.
 */
export type Px = { x: number; y: number };

function outline(ctx: CanvasRenderingContext2D, pts: Px[], half: (t: number) => number): void {
  const left: Px[] = [];
  const right: Px[] = [];
  pts.forEach((p, i) => {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
    const l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const nx = -(b.y - a.y) / l, ny = (b.x - a.x) / l;
    const h = half(i / (pts.length - 1));
    left.push({ x: p.x + nx * h, y: p.y + ny * h });
    right.push({ x: p.x - nx * h, y: p.y - ny * h });
  });
  ctx.beginPath();
  for (const p of [...left, ...right.reverse()]) ctx.lineTo(p.x, p.y);
  ctx.closePath();
  ctx.fill();
}

/** One hand-drawn hair along `path`: full in the middle, fine at the end you finish on. */
export function drawStrand(ctx: CanvasRenderingContext2D, path: Px[], width: number, colour: string, alpha: number): void {
  if (path.length < 2) return;
  // Even out the hand's wobble (three-point average, ends kept).
  let pts = path;
  for (let k = 0; k < 3; k++) pts = pts.map((p, i) => (i && i < pts.length - 1 ? { x: (pts[i - 1].x + p.x * 2 + pts[i + 1].x) / 4, y: (pts[i - 1].y + p.y * 2 + pts[i + 1].y) / 4 } : p));
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = colour;
  outline(ctx, pts, (t) => (width / 2) * Math.min(1, 0.45 + t * 3) * (1 - t) ** 0.6 + 0.12);
  ctx.restore();
}
