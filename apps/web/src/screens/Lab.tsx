import * as Tabs from '@radix-ui/react-tabs';
import { useState } from 'react';
import { Badge, cn } from '@rivervanta/ui';
import { PageHeader } from '../components/AppShell';
import { EquityLab, type LabPreset } from './lab/EquityLab';
import { HandSimulator } from './lab/HandSimulator';
import { TwoDevice } from './lab/TwoDevice';

const TAB =
  'h-9 rounded-lg px-3 text-[13px] font-medium text-muted transition-colors data-[state=active]:bg-surface data-[state=active]:text-text data-[state=active]:shadow-[inset_0_0_0_1px_var(--color-line)] hover:text-text';

export default function Lab() {
  const [tab, setTab] = useState('equity');
  const [preset, setPreset] = useState<LabPreset | null>(null);
  const [presetKey, setPresetKey] = useState(0);
  return (
    <div>
      <PageHeader
        title="Simulation Lab"
        eyebrow={<Badge tone="accent">Controlled educational environment · virtual chips</Badge>}
        description="Explore No-Limit Hold'em situations with exact enumeration or seeded Monte Carlo. Outputs are probabilities under stated assumptions, not solved strategies."
      />
      <Tabs.Root value={tab} onValueChange={setTab}>
        <Tabs.List
          aria-label="Simulation Lab sections"
          className="scrollbar-none mb-4 flex gap-1 overflow-x-auto rounded-xl border border-line bg-bg-2/60 p-1 sm:w-fit"
        >
          <Tabs.Trigger value="equity" className={cn(TAB)}>
            <span className="sm:hidden">Equity</span>
            <span className="hidden sm:inline">Equity & decisions</span>
          </Tabs.Trigger>
          <Tabs.Trigger value="sim" className={cn(TAB)}>
            <span className="sm:hidden">Simulator</span>
            <span className="hidden sm:inline">Hand simulator</span>
          </Tabs.Trigger>
          <Tabs.Trigger value="display" className={cn(TAB)}>
            <span className="sm:hidden">Two-device</span>
            <span className="hidden sm:inline">Two-device demo</span>
          </Tabs.Trigger>
        </Tabs.List>
        <Tabs.Content value="equity" className="outline-none">
          <EquityLab key={presetKey} preset={preset} />
        </Tabs.Content>
        <Tabs.Content value="sim" className="outline-none" forceMount hidden={tab !== 'sim'}>
          <HandSimulator
            onAnalyse={(p) => {
              setPreset(p);
              setPresetKey((k) => k + 1);
              setTab('equity');
            }}
          />
        </Tabs.Content>
        <Tabs.Content value="display" className="outline-none">
          <TwoDevice />
        </Tabs.Content>
      </Tabs.Root>
    </div>
  );
}
