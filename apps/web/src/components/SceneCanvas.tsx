import { useEffect, useRef } from 'react';
import {
  SCENE_HEIGHT,
  SCENE_WIDTH,
  buildScene,
  drawPrimitives,
  type SceneState,
} from '@rivervanta/vision';
import { cn } from '@rivervanta/ui';

/** Renders the controlled scene with Canvas 2D at the element's device-pixel size. */
export function SceneCanvas({
  scene,
  className,
  label = 'Controlled simulation table',
}: {
  readonly scene: SceneState;
  readonly className?: string;
  readonly label?: string;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const draw = (): void => {
      const r = canvas.getBoundingClientRect();
      const dpr = Math.min(3, window.devicePixelRatio || 1);
      const scale = Math.min(r.width / SCENE_WIDTH, r.height / SCENE_HEIGHT);
      canvas.width = Math.max(1, Math.round(r.width * dpr));
      canvas.height = Math.max(1, Math.round(r.height * dpr));
      const ctx = canvas.getContext('2d')!;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = '#090C12';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      const ox = (r.width - SCENE_WIDTH * scale) / 2;
      const oy = (r.height - SCENE_HEIGHT * scale) / 2;
      ctx.translate(ox * dpr, oy * dpr);
      drawPrimitives(ctx, buildScene(scene), scale * dpr);
    };
    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(canvas);
    void document.fonts?.ready.then(draw);
    return () => ro.disconnect();
  }, [scene]);
  return (
    <canvas
      ref={ref}
      role="img"
      aria-label={label}
      className={cn('block h-full w-full', className)}
    />
  );
}
