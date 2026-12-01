import { ExternalLink, MonitorSmartphone, ScanLine } from 'lucide-react';
import { useMemo } from 'react';
import { createHand, advanceBots } from '@rivervanta/game-state';
import { sceneFromSimulation } from '@rivervanta/vision';
import { Button, Panel, PanelHeader, SectionLabel } from '@rivervanta/ui';
import { SceneCanvas } from '../../components/SceneCanvas';
import { navigate } from '../../lib/router';

export function TwoDevice() {
  const preview = useMemo(() => {
    const s = advanceBots(
      createHand({
        seed: 5,
        players: ['Hero', 'Ada', 'Bram', 'Cleo'].map((label, i) => ({
          label,
          stack: 200,
          isHero: i === 0,
        })),
        dealerSeat: 1,
        smallBlind: 1,
        bigBlind: 2,
      }),
      null,
    );
    return sceneFromSimulation(s, 517, false);
  }, []);
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
      <div className="space-y-3">
        <div className="aspect-video overflow-hidden rounded-2xl border border-line">
          <SceneCanvas scene={preview} label="Preview of the controlled display" />
        </div>
        <p className="text-[12px] text-faint">
          Preview of the controlled display. Corner markers enable perspective correction; the strip
          at the top encodes a checksummed session signature that unlocks live analysis on the
          scanning device.
        </p>
      </div>
      <Panel>
        <PanelHeader title="Two-device demonstration" />
        <div className="space-y-4 px-4 py-4 text-[13px] text-muted">
          <ol className="space-y-3">
            <li className="flex gap-3">
              <MonitorSmartphone size={18} className="mt-0.5 shrink-0 text-accent-2" />
              <div>
                <div className="text-text">Device A — display</div>
                Open Display mode on a laptop, tablet or second phone. It plays seeded simulated
                hands full-screen and keeps the screen awake.
              </div>
            </li>
            <li className="flex gap-3">
              <ScanLine size={18} className="mt-0.5 shrink-0 text-accent-2" />
              <div>
                <div className="text-text">Device B — scanner</div>
                Open the Vision Scanner here and frame all four corner markers. Reduce screen glare
                and avoid steep angles.
              </div>
            </li>
          </ol>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="primary"
              icon={<ExternalLink size={15} />}
              onClick={() => window.open('/display', '_blank', 'noopener')}
            >
              Open Display mode
            </Button>
            <Button
              variant="secondary"
              icon={<ScanLine size={15} />}
              onClick={() => navigate('/scanner')}
            >
              Open Scanner
            </Button>
          </div>
          <div className="rounded-lg border border-line bg-bg/40 p-3 text-[12px]">
            <SectionLabel>Scope</SectionLabel>
            <p className="mt-1">
              The display is an original synthetic environment with virtual chips. Live equity on
              the scanner is enabled only after the display signature is verified.
            </p>
          </div>
        </div>
      </Panel>
    </div>
  );
}
