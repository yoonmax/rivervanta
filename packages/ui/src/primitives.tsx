import * as SwitchPrimitive from '@radix-ui/react-switch';
import * as SliderPrimitive from '@radix-ui/react-slider';
import { forwardRef, type ButtonHTMLAttributes, type HTMLAttributes, type ReactNode } from 'react';
import type { ConfidenceLevel } from '@rivervanta/shared';
import { cn } from './cn';

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  readonly variant?: ButtonVariant;
  readonly size?: 'sm' | 'md' | 'lg';
  readonly icon?: ReactNode;
}

const variants: Record<ButtonVariant, string> = {
  primary:
    'bg-accent text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.18)] hover:bg-[#6a8ef7] active:bg-[#4c72e6] disabled:bg-surface-2 disabled:text-faint',
  secondary:
    'bg-surface text-text border border-line hover:border-line-strong hover:bg-surface-2 disabled:text-faint',
  ghost: 'text-muted hover:text-text hover:bg-surface/70 disabled:text-faint',
  danger: 'bg-error/10 text-error border border-error/30 hover:bg-error/15',
};

const sizes = {
  sm: 'h-9 px-3 text-[13px] gap-1.5 rounded-lg',
  md: 'h-11 px-4 text-sm gap-2 rounded-xl',
  lg: 'h-12 px-5 text-[15px] gap-2.5 rounded-xl',
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'secondary', size = 'md', icon, className, children, type = 'button', ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      className={cn(
        'inline-flex select-none items-center justify-center font-medium tracking-[-0.01em] transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed',
        variants[variant],
        sizes[size],
        className,
      )}
      {...rest}
    >
      {icon}
      {children}
    </button>
  );
});

export function Panel({ className, children, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        'rounded-[var(--radius-card)] border border-line bg-bg-2/80 shadow-[0_1px_0_rgba(255,255,255,0.03)_inset] backdrop-blur-sm',
        className,
      )}
      {...rest}
    >
      {children}
    </div>
  );
}

export function PanelHeader({
  title,
  meta,
  className,
}: {
  readonly title: ReactNode;
  readonly meta?: ReactNode;
  readonly className?: string;
}) {
  return (
    <div
      className={cn(
        'flex items-center justify-between gap-3 border-b border-line px-4 py-3',
        className,
      )}
    >
      <h2 className="text-[13px] font-medium tracking-[-0.005em] text-text">{title}</h2>
      {meta && <div className="text-xs text-muted">{meta}</div>}
    </div>
  );
}

export function Metric({
  label,
  value,
  unit,
  hint,
  tone = 'default',
  className,
}: {
  readonly label: string;
  readonly value: ReactNode;
  readonly unit?: string;
  readonly hint?: ReactNode;
  readonly tone?: 'default' | 'success' | 'warning' | 'error' | 'accent';
  readonly className?: string;
}) {
  const toneClass = {
    default: 'text-text',
    success: 'text-success',
    warning: 'text-warning',
    error: 'text-error',
    accent: 'text-accent-2',
  }[tone];
  return (
    <div className={cn('min-w-0', className)}>
      <div className="truncate text-[11px] font-medium uppercase tracking-[0.08em] text-faint">
        {label}
      </div>
      <div className={cn('mt-1 truncate font-mono text-[15px] tabular-nums', toneClass)}>
        {value}
        {unit && <span className="ml-1 text-xs text-muted">{unit}</span>}
      </div>
      {hint && <div className="mt-0.5 truncate text-[11px] text-muted">{hint}</div>}
    </div>
  );
}

const statusTone = {
  ok: 'bg-success',
  warn: 'bg-warning',
  error: 'bg-error',
  idle: 'bg-faint',
  active: 'bg-accent',
} as const;

export function StatusDot({
  tone,
  pulse = false,
  className,
}: {
  readonly tone: keyof typeof statusTone;
  readonly pulse?: boolean;
  readonly className?: string;
}) {
  return (
    <span className={cn('relative inline-flex size-2 shrink-0', className)} aria-hidden>
      {pulse && (
        <span
          className={cn(
            'absolute inset-0 animate-ping rounded-full opacity-50 motion-reduce:animate-none',
            statusTone[tone],
          )}
        />
      )}
      <span className={cn('relative inline-flex size-2 rounded-full', statusTone[tone])} />
    </span>
  );
}

export function Badge({
  children,
  tone = 'default',
  className,
}: {
  readonly children: ReactNode;
  readonly tone?: 'default' | 'accent' | 'success' | 'warning' | 'error';
  readonly className?: string;
}) {
  const t = {
    default: 'border-line text-muted',
    accent: 'border-accent/40 text-accent-2 bg-accent/10',
    success: 'border-success/30 text-success bg-success/10',
    warning: 'border-warning/30 text-warning bg-warning/10',
    error: 'border-error/30 text-error bg-error/10',
  }[tone];
  return (
    <span
      className={cn(
        'inline-flex h-5 items-center gap-1 rounded-md border px-1.5 text-[11px] font-medium whitespace-nowrap',
        t,
        className,
      )}
    >
      {children}
    </span>
  );
}

const levelColor: Record<ConfidenceLevel, string> = {
  high: 'bg-success',
  medium: 'bg-accent',
  low: 'bg-warning',
  rejected: 'bg-error',
};

/** Horizontal confidence meter with the numeric score. */
export function ConfidenceMeter({
  score,
  level,
  className,
  showValue = true,
}: {
  readonly score: number;
  readonly level: ConfidenceLevel;
  readonly className?: string;
  readonly showValue?: boolean;
}) {
  return (
    <div
      className={cn('flex items-center gap-2', className)}
      title={`Confidence ${(score * 100).toFixed(0)}% (${level})`}
    >
      <div className="h-1 w-full min-w-10 overflow-hidden rounded-full bg-line">
        <div
          className={cn('h-full rounded-full transition-[width] duration-300', levelColor[level])}
          style={{ width: `${Math.max(2, score * 100)}%` }}
        />
      </div>
      {showValue && (
        <span className="w-8 shrink-0 text-right font-mono text-[11px] tabular-nums text-muted">
          {(score * 100).toFixed(0)}
        </span>
      )}
    </div>
  );
}

export function Toggle({
  checked,
  onCheckedChange,
  label,
  description,
  id,
}: {
  readonly checked: boolean;
  readonly onCheckedChange: (v: boolean) => void;
  readonly label: string;
  readonly description?: string;
  readonly id: string;
}) {
  return (
    <div className="flex items-start justify-between gap-4 py-3">
      <label htmlFor={id} className="min-w-0 cursor-pointer">
        <div className="text-sm text-text">{label}</div>
        {description && <div className="mt-0.5 text-xs text-muted">{description}</div>}
      </label>
      <SwitchPrimitive.Root
        id={id}
        checked={checked}
        onCheckedChange={onCheckedChange}
        className="relative mt-0.5 inline-flex h-6 w-10 shrink-0 cursor-pointer items-center rounded-full border border-line bg-surface transition-colors data-[state=checked]:border-accent data-[state=checked]:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        <SwitchPrimitive.Thumb className="block size-4 translate-x-1 rounded-full bg-text shadow transition-transform duration-150 data-[state=checked]:translate-x-[19px]" />
      </SwitchPrimitive.Root>
    </div>
  );
}

export function Slider({
  value,
  onValueChange,
  min,
  max,
  step,
  label,
  format,
  id,
}: {
  readonly value: number;
  readonly onValueChange: (v: number) => void;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly label: string;
  readonly format?: (v: number) => string;
  readonly id: string;
}) {
  return (
    <div className="py-2">
      <div className="mb-2 flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="text-[13px] text-muted">
          {label}
        </label>
        <span className="font-mono text-[13px] tabular-nums text-text">
          {format ? format(value) : value}
        </span>
      </div>
      <SliderPrimitive.Root
        id={id}
        value={[value]}
        min={min}
        max={max}
        step={step}
        onValueChange={(v) => onValueChange(v[0] ?? value)}
        className="relative flex h-6 w-full touch-none select-none items-center"
        aria-label={label}
      >
        <SliderPrimitive.Track className="relative h-1 grow overflow-hidden rounded-full bg-line">
          <SliderPrimitive.Range className="absolute h-full bg-accent" />
        </SliderPrimitive.Track>
        <SliderPrimitive.Thumb className="block size-5 rounded-full border-2 border-accent bg-bg shadow focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent" />
      </SliderPrimitive.Root>
    </div>
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
  className,
}: {
  readonly value: T;
  readonly options: readonly { value: T; label: string }[];
  readonly onChange: (v: T) => void;
  readonly label: string;
  readonly className?: string;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={cn(
        'scrollbar-none inline-flex max-w-full overflow-x-auto rounded-xl border border-line bg-bg p-0.5',
        className,
      )}
    >
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            'h-8 flex-1 whitespace-nowrap rounded-[10px] px-3 text-[13px] font-medium transition-colors',
            value === o.value
              ? 'bg-surface-2 text-text shadow-[inset_0_0_0_1px_var(--color-line-strong)]'
              : 'text-muted hover:text-text',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function SectionLabel({
  children,
  className,
}: {
  readonly children: ReactNode;
  readonly className?: string;
}) {
  return (
    <div className={cn('text-[11px] font-medium uppercase tracking-[0.1em] text-faint', className)}>
      {children}
    </div>
  );
}
