import { create } from 'zustand';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

interface PwaState {
  installEvent: BeforeInstallPromptEvent | null;
  installed: boolean;
  needRefresh: boolean;
  offlineReady: boolean;
  updateSW: ((reload?: boolean) => Promise<void>) | null;
  swRegistered: boolean;
  online: boolean;
  set: (p: Partial<PwaState>) => void;
}

export const usePwa = create<PwaState>()((set) => ({
  installEvent: null,
  installed: false,
  needRefresh: false,
  offlineReady: false,
  updateSW: null,
  swRegistered: false,
  online: typeof navigator === 'undefined' ? true : navigator.onLine,
  set: (p) => set(p),
}));

export function isStandalone(): boolean {
  return (
    window.matchMedia?.('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

export function isIOS(): boolean {
  const ua = navigator.userAgent;
  return /iPad|iPhone|iPod/.test(ua) || (ua.includes('Mac') && navigator.maxTouchPoints > 1);
}

export async function initPwa(): Promise<void> {
  const st = usePwa.getState();
  st.set({ installed: isStandalone() });
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    usePwa.getState().set({ installEvent: e as BeforeInstallPromptEvent });
  });
  window.addEventListener('appinstalled', () =>
    usePwa.getState().set({ installed: true, installEvent: null }),
  );
  window.addEventListener('online', () => usePwa.getState().set({ online: true }));
  window.addEventListener('offline', () => usePwa.getState().set({ online: false }));
  if (!('serviceWorker' in navigator) || import.meta.env.DEV) return;
  const { registerSW } = await import('virtual:pwa-register');
  const updateSW = registerSW({
    immediate: true,
    onNeedRefresh: () => usePwa.getState().set({ needRefresh: true }),
    onOfflineReady: () => usePwa.getState().set({ offlineReady: true }),
    onRegisteredSW: (_url, reg) => {
      usePwa.getState().set({ swRegistered: !!reg });
      // Check for updates hourly while the app is open.
      if (reg) setInterval(() => void reg.update(), 60 * 60 * 1000);
    },
  });
  usePwa.getState().set({ updateSW });
}

export async function promptInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
  const ev = usePwa.getState().installEvent;
  if (!ev) return 'unavailable';
  await ev.prompt();
  const choice = await ev.userChoice;
  usePwa.getState().set({ installEvent: null });
  return choice.outcome;
}

export async function cacheSummary(): Promise<{ name: string; entries: number }[]> {
  if (typeof caches === 'undefined') return [];
  const names = await caches.keys();
  return Promise.all(
    names.map(async (name) => ({ name, entries: (await (await caches.open(name)).keys()).length })),
  );
}
