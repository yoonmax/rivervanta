import {
  Activity,
  FlaskConical,
  Film,
  History,
  Home,
  ScanLine,
  Settings2,
  WifiOff,
  type LucideIcon,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { Button, Logo, Wordmark, cn } from '@rivervanta/ui';
import { Link, usePath } from '../lib/router';
import { usePwa } from '../lib/pwa';

interface NavItem {
  readonly href: string;
  readonly label: string;
  readonly short: string;
  readonly icon: LucideIcon;
}

export const NAV: readonly NavItem[] = [
  { href: '/', label: 'Home', short: 'Home', icon: Home },
  { href: '/scanner', label: 'Vision Scanner', short: 'Scan', icon: ScanLine },
  { href: '/analyzer', label: 'Recording Analyzer', short: 'Analyze', icon: Film },
  { href: '/lab', label: 'Simulation Lab', short: 'Lab', icon: FlaskConical },
  { href: '/history', label: 'Hand History', short: 'History', icon: History },
  { href: '/diagnostics', label: 'Diagnostics', short: 'Diag', icon: Activity },
  { href: '/settings', label: 'Settings', short: 'Settings', icon: Settings2 },
];

const MOBILE_TABS = NAV.slice(0, 5);

function isActive(path: string, href: string): boolean {
  return href === '/' ? path === '/' : path.startsWith(href);
}

function UpdateBanner() {
  const { needRefresh, updateSW, set } = usePwa();
  if (!needRefresh) return null;
  return (
    <div
      role="status"
      className="fixed inset-x-3 bottom-[calc(76px+env(safe-area-inset-bottom))] z-40 mx-auto flex max-w-md items-center justify-between gap-3 rounded-xl border border-accent/40 bg-bg-2/95 px-4 py-3 shadow-2xl backdrop-blur lg:bottom-6"
    >
      <div className="text-[13px] text-text">A new version of RiverVanta is available.</div>
      <div className="flex gap-1.5">
        <Button size="sm" variant="ghost" onClick={() => set({ needRefresh: false })}>
          Later
        </Button>
        <Button size="sm" variant="primary" onClick={() => void updateSW?.(true)}>
          Update
        </Button>
      </div>
    </div>
  );
}

export function AppShell({ children }: { readonly children: ReactNode }) {
  const path = usePath();
  const online = usePwa((s) => s.online);
  return (
    <div className="min-h-dvh bg-bg text-text">
      {/* Desktop rail */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 flex-col border-r border-line bg-bg/95 px-3 py-5 lg:flex">
        <Link
          href="/"
          className="mb-7 flex items-center gap-2.5 px-2.5"
          aria-label="RiverVanta home"
        >
          <Logo size={26} />
          <Wordmark height={17} className="text-text" />
        </Link>
        <nav aria-label="Primary" className="flex flex-col gap-0.5">
          {NAV.map((item) => {
            const active = isActive(path, item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'group flex h-10 items-center gap-3 rounded-lg px-2.5 text-[13px] font-medium transition-colors',
                  active
                    ? 'bg-surface text-text shadow-[inset_0_0_0_1px_var(--color-line)]'
                    : 'text-muted hover:bg-surface/50 hover:text-text',
                )}
              >
                <item.icon
                  size={17}
                  strokeWidth={1.75}
                  className={active ? 'text-accent-2' : 'text-faint group-hover:text-muted'}
                />
                {item.label}
              </Link>
            );
          })}
        </nav>
        <div className="mt-auto space-y-2 px-2.5 text-[11px] leading-relaxed text-faint">
          {!online && (
            <div className="flex items-center gap-1.5 text-warning">
              <WifiOff size={13} /> Offline — local features available
            </div>
          )}
          <p>
            All processing runs on this device. Live strategy is limited to the controlled
            Simulation Lab.
          </p>
          <p className="font-mono">v{__APP_VERSION__}</p>
        </div>
      </aside>

      {/* Mobile header */}
      <header className="pt-safe sticky top-0 z-30 border-b border-line/70 bg-bg/85 backdrop-blur-xl lg:hidden">
        <div className="flex h-13 items-center justify-between px-4">
          <Link href="/" className="flex items-center gap-2" aria-label="RiverVanta home">
            <Logo size={22} />
            <Wordmark height={15} className="text-text" />
          </Link>
          <div className="flex items-center gap-1">
            {!online && <WifiOff size={15} className="mr-1 text-warning" aria-label="Offline" />}
            {NAV.slice(5).map((item) => (
              <Link
                key={item.href}
                href={item.href}
                aria-label={item.label}
                aria-current={isActive(path, item.href) ? 'page' : undefined}
                className={cn(
                  'grid size-10 place-items-center rounded-lg',
                  isActive(path, item.href) ? 'bg-surface text-text' : 'text-muted',
                )}
              >
                <item.icon size={18} strokeWidth={1.75} />
              </Link>
            ))}
          </div>
        </div>
      </header>

      <main className="lg:pl-60">
        <div className="mx-auto w-full max-w-[1400px] px-4 pb-[calc(88px+env(safe-area-inset-bottom))] pt-4 sm:px-6 lg:px-8 lg:pb-10 lg:pt-8">
          {children}
        </div>
      </main>

      {/* Mobile tab bar */}
      <nav
        aria-label="Primary"
        className="pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-line/70 bg-bg/90 backdrop-blur-xl lg:hidden"
      >
        <div className="grid grid-cols-5">
          {MOBILE_TABS.map((item) => {
            const active = isActive(path, item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'flex h-[60px] flex-col items-center justify-center gap-1 text-[10.5px] font-medium',
                  active ? 'text-text' : 'text-faint',
                )}
              >
                <item.icon
                  size={20}
                  strokeWidth={active ? 2 : 1.6}
                  className={active ? 'text-accent-2' : ''}
                />
                {item.short}
              </Link>
            );
          })}
        </div>
      </nav>
      <UpdateBanner />
    </div>
  );
}

export function PageHeader({
  title,
  description,
  actions,
  eyebrow,
}: {
  readonly title: string;
  readonly description?: ReactNode;
  readonly actions?: ReactNode;
  readonly eyebrow?: ReactNode;
}) {
  return (
    <div className="mb-5 flex flex-col gap-3 sm:mb-6 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {eyebrow && <div className="mb-1.5">{eyebrow}</div>}
        <h1 className="text-[22px] font-semibold tracking-[-0.025em] text-text sm:text-[26px]">
          {title}
        </h1>
        {description && (
          <p className="mt-1 max-w-2xl text-[13.5px] leading-relaxed text-muted">{description}</p>
        )}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap gap-2">{actions}</div>}
    </div>
  );
}
