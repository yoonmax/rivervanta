import { Download, Loader2, RotateCcw, ShieldCheck, Trash2 } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { Badge, Button, Panel, PanelHeader, Segmented, Toggle } from '@rivervanta/ui';
import { PageHeader } from '../components/AppShell';
import { InstallCard } from '../components/InstallCard';
import { formatBytes } from '../lib/capabilities';
import { clearAllData, db } from '../lib/db';
import {
  cachedModelBytes,
  downloadModelAssets,
  fetchModelMeta,
  isModelCached,
  remoteSizes,
  removeModelAssets,
  type ModelMeta,
} from '../lib/model-cache';
import { usePwa } from '../lib/pwa';
import { useRuntimeStats } from '../lib/runtime-stats';
import { PRESETS, useSettings, type PerformancePreset } from '../lib/settings';
import { getVisionClient } from '../lib/vision-client';

function Section({
  id,
  title,
  children,
  meta,
}: {
  readonly id?: string;
  readonly title: string;
  readonly children: ReactNode;
  readonly meta?: ReactNode;
}) {
  return (
    <Panel id={id} className="scroll-mt-20">
      <PanelHeader title={title} meta={meta} />
      <div className="px-4 py-2">{children}</div>
    </Panel>
  );
}

function Row({
  label,
  description,
  children,
}: {
  readonly label: string;
  readonly description?: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
      <div className="min-w-0">
        <div className="text-sm text-text">{label}</div>
        {description && <div className="mt-0.5 text-xs text-muted">{description}</div>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

export default function SettingsScreen() {
  const s = useSettings();
  const stats = useRuntimeStats();
  const { swRegistered, offlineReady, updateSW, needRefresh } = usePwa();
  const [usage, setUsage] = useState<{ usage: number; quota: number } | null>(null);
  const [persisted, setPersisted] = useState<boolean | null>(null);
  const [sessions, setSessions] = useState(0);
  const [modelCached, setModelCached] = useState(false);
  const [modelBytes, setModelBytes] = useState(0);
  const [remote, setRemote] = useState<number | null>(null);
  const [meta, setMeta] = useState<ModelMeta | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [modelError, setModelError] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const refresh = async (): Promise<void> => {
    const est = await navigator.storage?.estimate?.();
    if (est) setUsage({ usage: est.usage ?? 0, quota: est.quota ?? 0 });
    setPersisted((await navigator.storage?.persisted?.()) ?? null);
    setSessions(await db.sessions.count());
    setModelCached(await isModelCached());
    setModelBytes(await cachedModelBytes());
    setMeta(await fetchModelMeta());
  };

  useEffect(() => {
    void refresh();
    void remoteSizes().then((r) =>
      setRemote(
        Object.values(r).every((v) => v !== null)
          ? Object.values(r).reduce<number>((a, b) => a + (b ?? 0), 0)
          : null,
      ),
    );
  }, []);

  const download = async (): Promise<void> => {
    setModelError(null);
    setProgress(0);
    try {
      await downloadModelAssets((loaded, total) => setProgress(total ? loaded / total : null));
      await refresh();
    } catch (e) {
      setModelError(e instanceof Error ? e.message : String(e));
    } finally {
      setProgress(null);
    }
  };

  const setClassifier = async (kind: 'template' | 'onnx'): Promise<void> => {
    setModelError(null);
    try {
      const r = await getVisionClient().setClassifier(kind);
      s.set({ classifier: kind });
      stats.update({
        classifier: r.kind,
        modelVersion: r.version,
        backend: kind === 'onnx' ? 'ONNX Runtime Web (WASM)' : 'JavaScript (Web Worker)',
      });
    } catch (e) {
      setModelError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <div>
      <PageHeader title="Settings" description="Preferences are stored in this browser only." />
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-4">
          <Section title="Appearance">
            <Row
              label="Theme"
              description="RiverVanta uses a single dark theme tuned for camera work and low glare."
            >
              <Badge>Dark</Badge>
            </Row>
            <Row
              label="Motion"
              description="Follow the system setting or always minimise animation."
            >
              <Segmented
                label="Motion"
                value={s.reduceMotion}
                onChange={(v) => s.set({ reduceMotion: v })}
                options={[
                  { value: 'system', label: 'System' },
                  { value: 'always', label: 'Reduced' },
                ]}
              />
            </Row>
          </Section>

          <Section title="Camera">
            <Row
              label="Preferred camera"
              description="Rear camera is recommended for scanning another screen."
            >
              <Segmented
                label="Camera"
                value={s.facingMode}
                onChange={(v) => s.set({ facingMode: v, deviceId: null })}
                options={[
                  { value: 'environment', label: 'Rear' },
                  { value: 'user', label: 'Front' },
                ]}
              />
            </Row>
            <Row
              label="Capture resolution"
              description="Higher resolution helps small text; costs more processing."
            >
              <Segmented
                label="Resolution"
                value={s.resolution}
                onChange={(v) => s.set({ resolution: v })}
                options={[
                  { value: '720p', label: '720p' },
                  { value: '1080p', label: '1080p' },
                ]}
              />
            </Row>
            <Row
              label="Manual calibration"
              description={
                s.calibration
                  ? 'A manual display quad is saved and used when markers are not found.'
                  : 'None saved. Set it from the Scanner.'
              }
            >
              <Button
                size="sm"
                variant="secondary"
                disabled={!s.calibration}
                onClick={() => s.set({ calibration: null })}
              >
                Clear
              </Button>
            </Row>
          </Section>

          <Section title="Performance">
            <div className="py-3">
              <Segmented<PerformancePreset>
                label="Performance preset"
                className="w-full"
                value={s.preset}
                onChange={(v) => s.set({ preset: v })}
                options={(Object.keys(PRESETS) as PerformancePreset[]).map((k) => ({
                  value: k,
                  label: PRESETS[k].label,
                }))}
              />
              <p className="mt-2 text-xs text-muted">
                {PRESETS[s.preset].description}. Frames that arrive while the worker is busy are
                skipped rather than queued.
              </p>
            </div>
          </Section>

          <Section title="Recognition">
            <Toggle
              id="ov"
              label="Show recognition overlays"
              checked={s.showOverlays}
              onCheckedChange={(v) => s.set({ showOverlays: v })}
            />
            <Toggle
              id="lbl"
              label="Show labels and confidence"
              checked={s.showLabels}
              onCheckedChange={(v) => s.set({ showLabels: v })}
            />
            <Toggle
              id="retro"
              label="Read third-party card designs"
              description="When no RiverVanta display is found, read coloured-face cards from other apps for retrospective review. Positions are inferred; live analysis stays off."
              checked={s.retrospectiveReader}
              onCheckedChange={(v) => s.set({ retrospectiveReader: v })}
            />
            <Row
              label="Card classifier"
              description="Classical template matching is built in. The learned CNN is optional and downloaded on request."
            >
              <Segmented
                label="Classifier"
                value={s.classifier}
                onChange={(v) => void setClassifier(v)}
                options={[
                  { value: 'template', label: 'Classical' },
                  { value: 'onnx', label: 'Learned CNN' },
                ]}
              />
            </Row>
          </Section>

          <Section
            title="Models"
            meta={
              meta ? (
                <Badge tone={meta.status === 'trained-synthetic' ? 'accent' : 'warning'}>
                  {meta.status}
                </Badge>
              ) : null
            }
          >
            <div className="space-y-3 py-3 text-[12.5px] text-muted">
              {meta ? (
                <p>
                  <span className="text-text">{meta.name}</span> v{meta.version} — small CNN trained
                  only on RiverVanta synthetic cards. Not validated on third-party card designs.
                </p>
              ) : (
                <p>No model metadata found on the server.</p>
              )}
              <p>
                Download size{' '}
                {formatBytes(
                  remote ??
                    __ORT_WASM_BYTES__ + ((meta as { sizeBytes?: number } | null)?.sizeBytes ?? 0),
                )}{' '}
                (model + ONNX Runtime WebAssembly). Stored in a dedicated cache;{' '}
                {modelCached
                  ? `currently ${formatBytes(modelBytes)} on this device.`
                  : 'not downloaded.'}
              </p>
              {progress !== null && (
                <div className="h-1.5 overflow-hidden rounded-full bg-line">
                  <div
                    className="h-full bg-accent transition-[width]"
                    style={{ width: `${(progress ?? 0) * 100}%` }}
                  />
                </div>
              )}
              {modelError && <p className="text-error">{modelError}</p>}
              <div className="flex flex-wrap gap-2">
                {modelCached ? (
                  <Button
                    size="sm"
                    variant="danger"
                    icon={<Trash2 size={14} />}
                    onClick={() =>
                      void removeModelAssets().then(() => {
                        if (s.classifier === 'onnx') void setClassifier('template');
                        return refresh();
                      })
                    }
                  >
                    Remove model
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    variant="primary"
                    icon={
                      progress !== null ? (
                        <Loader2 size={14} className="animate-spin" />
                      ) : (
                        <Download size={14} />
                      )
                    }
                    disabled={progress !== null || !meta}
                    onClick={() => void download()}
                  >
                    Download learned classifier
                  </Button>
                )}
              </div>
            </div>
          </Section>
        </div>

        <div className="space-y-4">
          <Section title="Storage">
            <Row
              label="Usage"
              description={
                persisted
                  ? 'Persistent storage granted.'
                  : 'Browser may evict data under storage pressure.'
              }
            >
              <span className="font-mono text-[13px] text-text">
                {usage ? `${formatBytes(usage.usage)} / ${formatBytes(usage.quota)}` : '—'}
              </span>
            </Row>
            <Row label="Saved sessions" description="Stored in IndexedDB on this device.">
              <span className="font-mono text-[13px] text-text">{sessions}</span>
            </Row>
            <Row
              label="Persistent storage"
              description="Ask the browser not to evict saved sessions."
            >
              <Button
                size="sm"
                variant="secondary"
                disabled={persisted === true}
                onClick={() => void navigator.storage?.persist?.().then(() => refresh())}
              >
                {persisted ? 'Granted' : 'Request'}
              </Button>
            </Row>
            <Row
              label="Delete all history"
              description="Removes every saved session and benchmark. Cannot be undone."
            >
              {confirmClear ? (
                <Button
                  size="sm"
                  variant="danger"
                  onClick={() =>
                    void clearAllData().then(() => {
                      setConfirmClear(false);
                      setMessage('All local history deleted.');
                      return refresh();
                    })
                  }
                >
                  Confirm delete
                </Button>
              ) : (
                <Button
                  size="sm"
                  variant="danger"
                  icon={<Trash2 size={14} />}
                  onClick={() => setConfirmClear(true)}
                >
                  Delete
                </Button>
              )}
            </Row>
            {message && <p className="pb-3 text-[12.5px] text-success">{message}</p>}
          </Section>

          <Section title="Offline availability">
            <Row
              label="Application shell"
              description="The service worker precaches the app (excluding optional models) so core features work offline."
            >
              <Badge tone={offlineReady || swRegistered ? 'success' : 'default'}>
                {offlineReady ? 'Ready offline' : swRegistered ? 'Installed' : 'Unavailable'}
              </Badge>
            </Row>
            {needRefresh && (
              <Row label="Update available" description="A newer version has been downloaded.">
                <Button size="sm" variant="primary" onClick={() => void updateSW?.(true)}>
                  Update now
                </Button>
              </Row>
            )}
          </Section>

          <InstallCard />

          <Section
            id="privacy"
            title="Privacy & responsible use"
            meta={<ShieldCheck size={15} className="text-success" />}
          >
            <ul className="list-disc space-y-1.5 py-3 pl-4 text-[12.5px] leading-relaxed text-muted">
              <li>
                Camera frames and imported files are processed on this device. Nothing is uploaded;
                there is no analytics or tracking.
              </li>
              <li>
                The camera is requested only when you start scanning and is released when you stop
                or leave the screen.
              </li>
              <li>
                RiverVanta never accesses poker platforms' software, network traffic or accounts,
                never automates play, and has no real-money features.
              </li>
              <li>
                Live probability output is limited to the built-in controlled simulator (verified by
                its display signature). Third-party footage is for recognition research and
                retrospective review.
              </li>
              <li>
                Optional downloads (learned model, OCR language data) are fetched only when you
                request them.
              </li>
            </ul>
          </Section>

          <Section title="About">
            <div className="grid grid-cols-2 gap-3 py-3 font-mono text-[12px] text-muted">
              <span>App version</span>
              <span className="text-text">{__APP_VERSION__}</span>
              <span>Built</span>
              <span className="text-text">{new Date(__BUILD_TIME__).toLocaleString()}</span>
              <span>Classifier</span>
              <span className="text-text">{stats.modelVersion}</span>
              <span>Learned model</span>
              <span className="text-text">{meta ? `${meta.name}@${meta.version}` : '—'}</span>
            </div>
            <div className="pb-3">
              <Button
                size="sm"
                variant="ghost"
                icon={<RotateCcw size={14} />}
                onClick={() => {
                  s.reset();
                  void setClassifier('template');
                  setMessage('Settings reset to defaults.');
                }}
              >
                Reset settings
              </Button>
            </div>
          </Section>
        </div>
      </div>
    </div>
  );
}
