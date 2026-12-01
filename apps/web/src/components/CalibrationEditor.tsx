import { useRef, type PointerEvent } from 'react';
import type { Point } from '@rivervanta/shared';
import { containRect } from './DetectionOverlay';

export type NormQuad = [Point, Point, Point, Point];

export const DEFAULT_QUAD: NormQuad = [
  { x: 0.12, y: 0.15 },
  { x: 0.88, y: 0.15 },
  { x: 0.88, y: 0.85 },
  { x: 0.12, y: 0.85 },
];

const LABELS = ['TL', 'TR', 'BR', 'BL'];

/**
 * Manual calibration: drag four handles onto the display's corner markers when automatic
 * detection fails (e.g. a marker is cropped). Coordinates are normalised to the frame.
 */
export function CalibrationEditor({
  quad,
  onChange,
  mediaSize,
}: {
  readonly quad: NormQuad;
  readonly onChange: (q: NormQuad) => void;
  readonly mediaSize: { width: number; height: number };
}) {
  const ref = useRef<HTMLDivElement>(null);
  const dragging = useRef<number | null>(null);
  const toNorm = (e: PointerEvent): Point | null => {
    const el = ref.current;
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const fit = containRect(r.width, r.height, mediaSize.width, mediaSize.height);
    return {
      x: Math.min(1, Math.max(0, (e.clientX - r.left - fit.x) / fit.w)),
      y: Math.min(1, Math.max(0, (e.clientY - r.top - fit.y) / fit.h)),
    };
  };
  const rect = ref.current?.getBoundingClientRect();
  const fit = rect
    ? containRect(rect.width, rect.height, mediaSize.width, mediaSize.height)
    : { x: 0, y: 0, w: 1, h: 1 };
  return (
    <div
      ref={ref}
      className="absolute inset-0 touch-none"
      onPointerMove={(e) => {
        if (dragging.current === null) return;
        const p = toNorm(e);
        if (!p) return;
        const next = [...quad] as NormQuad;
        next[dragging.current] = p;
        onChange(next);
      }}
      onPointerUp={() => (dragging.current = null)}
      onPointerCancel={() => (dragging.current = null)}
    >
      {rect && (
        <svg className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden>
          <polygon
            points={quad.map((p) => `${fit.x + p.x * fit.w},${fit.y + p.y * fit.h}`).join(' ')}
            fill="rgba(242,188,99,0.08)"
            stroke="#F2BC63"
            strokeWidth={1.5}
            strokeDasharray="5 4"
          />
        </svg>
      )}
      {rect &&
        quad.map((p, i) => (
          <button
            key={i}
            type="button"
            aria-label={`Calibration corner ${LABELS[i]}`}
            onPointerDown={(e) => {
              (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
              dragging.current = i;
            }}
            className="absolute grid size-11 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full"
            style={{ left: fit.x + p.x * fit.w, top: fit.y + p.y * fit.h }}
          >
            <span className="grid size-6 place-items-center rounded-full border-2 border-warning bg-bg/80 font-mono text-[8px] text-warning">
              {LABELS[i]}
            </span>
          </button>
        ))}
    </div>
  );
}
