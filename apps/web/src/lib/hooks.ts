import { useCallback, useEffect, useState } from 'react';
import type { SessionRecord } from './db';

export function useSessions(limit = 100): {
  sessions: SessionRecord[] | null;
  reload: () => void;
  error: string | null;
} {
  const [sessions, setSessions] = useState<SessionRecord[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    import('./db')
      .then((m) => m.listSessions(limit))
      .then((s) => live && setSessions(s))
      .catch((e: unknown) => live && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      live = false;
    };
  }, [limit, tick]);
  return { sessions, reload: useCallback(() => setTick((t) => t + 1), []), error };
}

export function useMediaQuery(q: string): boolean {
  const [m, setM] = useState(() => typeof window !== 'undefined' && window.matchMedia(q).matches);
  useEffect(() => {
    const mq = window.matchMedia(q);
    const on = (): void => setM(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, [q]);
  return m;
}
