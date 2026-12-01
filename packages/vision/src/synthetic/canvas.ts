import type { Primitive } from './scene';

type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

const SANS = '"Geist Variable", "Geist", "Inter", system-ui, sans-serif';
const MONO = '"Geist Mono Variable", "Geist Mono", ui-monospace, monospace';

function roundRectPath(ctx: Ctx2D, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

/** Draws the display list with Canvas 2D. Coordinates are canonical; `scale` maps to pixels. */
export function drawPrimitives(
  ctx: Ctx2D,
  prims: readonly Primitive[],
  scale = 1,
  offsetX = 0,
  offsetY = 0,
): void {
  ctx.save();
  ctx.setTransform(scale, 0, 0, scale, -offsetX * scale, -offsetY * scale);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const p of prims) {
    switch (p.t) {
      case 'rect':
        ctx.fillStyle = p.fill;
        if (p.r > 0) {
          roundRectPath(ctx, p.x, p.y, p.w, p.h, p.r);
          ctx.fill();
        } else ctx.fillRect(p.x, p.y, p.w, p.h);
        break;
      case 'rectStroke':
        ctx.strokeStyle = p.color;
        ctx.lineWidth = p.width;
        roundRectPath(ctx, p.x, p.y, p.w, p.h, p.r);
        ctx.stroke();
        break;
      case 'circle':
        ctx.fillStyle = p.fill;
        ctx.beginPath();
        ctx.arc(p.cx, p.cy, p.r, 0, Math.PI * 2);
        ctx.fill();
        break;
      case 'poly':
        ctx.fillStyle = p.fill;
        ctx.beginPath();
        for (let i = 0; i < p.pts.length; i += 2) {
          if (i === 0) ctx.moveTo(p.pts[0]!, p.pts[1]!);
          else ctx.lineTo(p.pts[i]!, p.pts[i + 1]!);
        }
        ctx.closePath();
        ctx.fill();
        break;
      case 'stroke':
        ctx.strokeStyle = p.color;
        ctx.lineWidth = p.width;
        ctx.beginPath();
        for (let i = 0; i < p.pts.length; i += 2) {
          if (i === 0) ctx.moveTo(p.pts[0]!, p.pts[1]!);
          else ctx.lineTo(p.pts[i]!, p.pts[i + 1]!);
        }
        if (p.pts.length === 2) ctx.lineTo(p.pts[0]! + 0.01, p.pts[1]!);
        ctx.stroke();
        break;
      case 'text':
        ctx.fillStyle = p.color;
        ctx.font = `${p.weight} ${p.size}px ${p.mono ? MONO : SANS}`;
        ctx.textAlign = p.align;
        ctx.textBaseline = 'alphabetic';
        ctx.fillText(p.text, p.x, p.y);
        break;
    }
  }
  ctx.restore();
}
