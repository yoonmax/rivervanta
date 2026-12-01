import { useEffect, useRef } from 'react';
import type { ConfidenceLevel, Quad, RecognitionResult } from '@rivervanta/shared';
import { cardLabel } from '../lib/format';

const LEVEL_COLOR: Record<ConfidenceLevel, string> = {
  high: '#42D6A4',
  medium: '#567EF4',
  low: '#F2BC63',
  rejected: '#EF6679',
};

/** Computes the displayed content rectangle of an object-fit: contain media element. */
export function containRect(boxW: number, boxH: number, mediaW: number, mediaH: number) {
  const scale = Math.min(boxW / mediaW, boxH / mediaH);
  const w = mediaW * scale;
  const h = mediaH * scale;
  return { x: (boxW - w) / 2, y: (boxH - h) / 2, w, h };
}

/**
 * Draws actual recognition output (screen quad, card quads, labels, confidence) over
 * the media element. Nothing is drawn that the pipeline did not report.
 */
export function DetectionOverlay({
  result,
  showLabels = true,
  calibration,
  className,
}: {
  readonly result: RecognitionResult | null;
  readonly showLabels?: boolean;
  /** Normalised manual calibration quad to preview. */
  readonly calibration?: Quad | null;
  readonly className?: string;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const draw = (): void => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(rect.width * dpr);
      canvas.height = Math.round(rect.height * dpr);
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, rect.width, rect.height);
      if (!result) return;
      const fit = containRect(
        rect.width,
        rect.height,
        result.inputSize.width,
        result.inputSize.height,
      );
      const sx = fit.w / result.inputSize.width;
      const sy = fit.h / result.inputSize.height;
      const map = (p: { x: number; y: number }) => ({ x: fit.x + p.x * sx, y: fit.y + p.y * sy });
      const poly = (q: Quad) => {
        ctx.beginPath();
        q.forEach((p, i) => {
          const m = map(p);
          if (i === 0) ctx.moveTo(m.x, m.y);
          else ctx.lineTo(m.x, m.y);
        });
        ctx.closePath();
      };
      if (calibration) {
        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = '#F2BC63';
        ctx.lineWidth = 1.5;
        poly(
          calibration.map((p) => ({
            x: p.x * result.inputSize.width,
            y: p.y * result.inputSize.height,
          })) as unknown as Quad,
        );
        ctx.stroke();
        ctx.setLineDash([]);
      }
      if (result.screen.quad) {
        ctx.strokeStyle = result.screen.controlledScene
          ? 'rgba(86,126,244,0.9)'
          : 'rgba(242,188,99,0.9)';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([6, 5]);
        poly(result.screen.quad);
        ctx.stroke();
        ctx.setLineDash([]);
        for (const p of result.screen.quad) {
          const m = map(p);
          ctx.fillStyle = '#B4CBFF';
          ctx.fillRect(m.x - 3, m.y - 3, 6, 6);
        }
      }
      const fontPx = fit.w < 520 ? 9 : 11;
      ctx.font = `600 ${fontPx}px "Geist Mono Variable", ui-monospace, monospace`;
      ctx.textBaseline = 'top';
      for (const d of result.detections) {
        if (d.kind === 'marker') continue;
        const color = d.label === 'unresolved region' ? '#8D9BB1' : LEVEL_COLOR[d.confidence.level];
        ctx.strokeStyle = color;
        ctx.lineWidth = d.kind === 'card' ? 2 : 1.25;
        if (d.quad) poly(d.quad);
        else {
          const a = map({ x: d.box.x, y: d.box.y });
          ctx.beginPath();
          ctx.rect(a.x, a.y, d.box.width * sx, d.box.height * sy);
        }
        ctx.stroke();
        if (!showLabels) continue;
        const card =
          d.kind === 'card'
            ? result.cards.find(
                (c) =>
                  c.box && Math.abs(c.box.x - d.box.x) < 0.5 && Math.abs(c.box.y - d.box.y) < 0.5,
              )
            : null;
        const text =
          d.kind === 'card'
            ? `${card?.card ? cardLabel(card.card) : d.label === 'unresolved region' ? 'merged' : '?'} ${Math.round(d.confidence.score * 100)}`
            : `${d.label ?? ''}`;
        const a = map({ x: d.box.x, y: d.box.y });
        const tw = ctx.measureText(text).width + 8;
        ctx.fillStyle = 'rgba(9,12,18,0.85)';
        ctx.fillRect(a.x, a.y - fontPx - 6, tw, fontPx + 5);
        ctx.fillStyle = color;
        ctx.fillText(text, a.x + 4, a.y - fontPx - 4);
      }
    };
    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(canvas);
    return () => ro.disconnect();
  }, [result, showLabels, calibration]);
  return (
    <canvas
      ref={ref}
      className={className ?? 'pointer-events-none absolute inset-0 h-full w-full'}
      aria-hidden
    />
  );
}
