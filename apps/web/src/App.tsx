import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { Suspense, lazy, useEffect } from 'react';
import { AppShell } from './components/AppShell';
import { usePath } from './lib/router';
import { useSettings } from './lib/settings';
import { Home } from './screens/Home';

const Scanner = lazy(() => import('./screens/Scanner'));
const Analyzer = lazy(() => import('./screens/Analyzer'));
const Lab = lazy(() => import('./screens/Lab'));
const HistoryScreen = lazy(() => import('./screens/History'));
const Diagnostics = lazy(() => import('./screens/Diagnostics'));
const SettingsScreen = lazy(() => import('./screens/Settings'));
const DisplayMode = lazy(() => import('./screens/DisplayMode'));
const NotFound = lazy(() => import('./screens/NotFound'));

function route(path: string) {
  if (path === '/') return <Home />;
  if (path.startsWith('/scanner')) return <Scanner />;
  if (path.startsWith('/analyzer')) return <Analyzer />;
  if (path.startsWith('/lab')) return <Lab />;
  if (path.startsWith('/history')) return <HistoryScreen />;
  if (path.startsWith('/diagnostics')) return <Diagnostics />;
  if (path.startsWith('/settings')) return <SettingsScreen />;
  return <NotFound />;
}

function Fallback() {
  return (
    <div
      className="h-40 animate-pulse rounded-2xl bg-bg-2/60 motion-reduce:animate-none"
      aria-busy="true"
      aria-label="Loading"
    />
  );
}

export function App() {
  const path = usePath();
  const reduceMotion = useSettings((s) => s.reduceMotion);
  useEffect(() => {
    document.documentElement.dataset.reduceMotion = String(reduceMotion === 'always');
  }, [reduceMotion]);

  if (path.startsWith('/display')) {
    return (
      <Suspense fallback={null}>
        <DisplayMode />
      </Suspense>
    );
  }
  return (
    <MotionConfig reducedMotion={reduceMotion === 'always' ? 'always' : 'user'}>
      <AppShell>
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={path.split('/')[1] ?? ''}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
          >
            <Suspense fallback={<Fallback />}>{route(path)}</Suspense>
          </motion.div>
        </AnimatePresence>
      </AppShell>
    </MotionConfig>
  );
}
