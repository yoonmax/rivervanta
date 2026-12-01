import { useId } from 'react';
import { LOGO_INNER, LOGO_OUTER, WORDMARK } from './brand-paths';

export interface LogoProps {
  readonly size?: number;
  readonly mono?: boolean;
  readonly className?: string;
  readonly title?: string;
}

/** RiverVanta mark: geometric V with a floating inverted triangle. */
export function Logo({ size = 28, mono = false, className, title = 'RiverVanta' }: LogoProps) {
  const id = useId().replace(/:/g, '');
  const fill = mono ? 'currentColor' : `url(#rv-${id})`;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      className={className}
      role="img"
      aria-label={title}
    >
      {!mono && (
        <defs>
          <linearGradient
            id={`rv-${id}`}
            x1="20"
            y1="10"
            x2="66"
            y2="90"
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0" stopColor="#DCE6FF" />
            <stop offset="0.5" stopColor="#9DB5FD" />
            <stop offset="1" stopColor="#567EF4" />
          </linearGradient>
        </defs>
      )}
      <path d={LOGO_OUTER} fill={fill} />
      <path d={LOGO_INNER} fill={fill} />
    </svg>
  );
}

/** Lower-case "rivervanta" wordmark as outlined paths. */
export function Wordmark({
  height = 18,
  className,
}: {
  readonly height?: number;
  readonly className?: string;
}) {
  const top = 24; // includes the i-dot and t ascender (outline units)
  const h = WORDMARK.ascent - top + 2;
  const width = (WORDMARK.width / h) * height;
  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 ${top} ${WORDMARK.width} ${h}`}
      className={className}
      role="img"
      aria-label="rivervanta"
    >
      <path d={WORDMARK.d} fill="currentColor" />
    </svg>
  );
}
