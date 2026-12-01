import { Download, Share, SquarePlus, Check } from 'lucide-react';
import { Button, Panel } from '@rivervanta/ui';
import { isIOS, promptInstall, usePwa } from '../lib/pwa';

export function InstallCard({ compact = false }: { readonly compact?: boolean }) {
  const { installEvent, installed } = usePwa();
  const ios = typeof navigator !== 'undefined' && isIOS();
  return (
    <Panel className="p-4">
      <div className="flex items-start gap-3">
        <div className="grid size-9 shrink-0 place-items-center rounded-lg border border-line bg-surface text-accent-2">
          {installed ? <Check size={17} /> : <Download size={17} />}
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-[13.5px] font-medium text-text">
            {installed ? 'Installed' : 'Install RiverVanta'}
          </div>
          <p className="mt-0.5 text-[12.5px] leading-relaxed text-muted">
            {installed
              ? 'Running as an installed app. Core features work offline once cached.'
              : 'Install for a full-screen camera workspace and offline access to the Simulation Lab, history and demo.'}
          </p>
          {!installed && installEvent && (
            <Button
              variant="primary"
              size="sm"
              className="mt-3"
              onClick={() => void promptInstall()}
              icon={<Download size={15} />}
            >
              Install app
            </Button>
          )}
          {!installed && !installEvent && ios && (
            <ol className="mt-3 space-y-1.5 text-[12.5px] text-muted">
              <li className="flex items-center gap-2">
                <span className="font-mono text-faint">1</span> Open in Safari and tap{' '}
                <Share size={14} className="text-text" /> Share
              </li>
              <li className="flex items-center gap-2">
                <span className="font-mono text-faint">2</span> Choose{' '}
                <SquarePlus size={14} className="text-text" /> Add to Home Screen
              </li>
              <li className="flex items-center gap-2">
                <span className="font-mono text-faint">3</span> Launch RiverVanta from the Home
                Screen
              </li>
            </ol>
          )}
          {!installed && !installEvent && !ios && !compact && (
            <p className="mt-2 text-[12px] text-faint">
              Your browser has not offered an install prompt. In Chrome or Edge use the install icon
              in the address bar; Firefox desktop does not support installing web apps.
            </p>
          )}
        </div>
      </div>
    </Panel>
  );
}
