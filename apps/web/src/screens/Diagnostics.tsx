import { Download, FlaskConical, Gauge, Loader2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { calculateEquity } from '@rivervanta/poker';
import { createId, type BenchmarkResult } from '@rivervanta/shared';
import { BENCHMARK_CONDITIONS, type RecognitionBenchmark } from '@rivervanta/vision';
import { Badge, Button, Metric, Panel, PanelHeader, StatusDot, cn } from '@rivervanta/ui';
import { PageHeader } from '../components/AppShell';
import { BarList } from '../components/charts';
import { detectCapabilities, formatBytes, type Capability } from '../lib/capabilities';
import { listBenchmarks, saveBenchmark } from '../lib/db';
import { downloadText, ms, pct } from '../lib/format';
import { cachedModelBytes, fetchModelMeta, type ModelMeta } from '../lib/model-cache';
import { cacheSummary, usePwa } from '../lib/pwa';
import { useRuntimeStats } from '../lib/runtime-stats';
import { useSettings } from '../lib/settings';
import { getVisionClient } from '../lib/vision-client';

function toBenchmarkResult(
  b: RecognitionBenchmark,
  equityEvalsPerSec: number | null,
): BenchmarkResult {
  const t = b.totals;
  return {
    id: createId('bench'),
    suite: 'synthetic-recognition-v1',
    createdAt: new Date().toISOString(),
    environment: {
      userAgent: navigator.userAgent,
      hardwareConcurrency: navigator.hardwareConcurrency ?? null,
      backend:
        b.classifier === 'onnx' ? 'ONNX Runtime Web (WASM, 1 thread)' : 'JavaScript (Web Worker)',
      classifier: b.classifier,
    },
    fixtureSet: `RiverVanta synthetic scenes × ${b.conditions.length} conditions × ${b.framesPerCondition}`,
    metrics: [
      {
        name: 'Card accuracy',
        value: t.cardAccuracy,
        unit: 'ratio',
        n: b.conditions.reduce((a, c) => a + c.cardsTruth, 0),
      },
      {
        name: 'Card misread rate',
        value: t.misreadRate,
        unit: 'ratio',
        n: b.conditions.reduce((a, c) => a + c.cardsTruth, 0),
      },
      {
        name: 'Unidentified / missed',
        value: t.unidentifiedRate,
        unit: 'ratio',
        n: b.conditions.reduce((a, c) => a + c.cardsTruth, 0),
      },
      { name: 'Screen detection', value: t.screenDetectionRate, unit: 'ratio', n: t.frames },
      { name: 'Pot OCR exact', value: t.potAccuracy, unit: 'ratio', n: t.frames },
      { name: 'Frame latency (mean)', value: t.latencyMeanMs, unit: 'ms', n: t.frames },
      { name: 'Frame latency (p95)', value: t.latencyP95Ms, unit: 'ms', n: t.frames },
      ...(equityEvalsPerSec
        ? [{ name: 'Equity engine throughput', value: equityEvalsPerSec, unit: 'hands/s', n: 1 }]
        : []),
    ],
    notes: [
      'Synthetic fixtures only; does not establish real-camera accuracy.',
      `Classifier ${b.classifierVersion}.`,
    ],
  };
}

export default function Diagnostics() {
  const stats = useRuntimeStats();
  const classifier = useSettings((s) => s.classifier);
  const { swRegistered, offlineReady, online } = usePwa();
  const [caps, setCaps] = useState<Capability[] | null>(null);
  const [caches, setCaches] = useState<{ name: string; entries: number }[]>([]);
  const [modelBytes, setModelBytes] = useState(0);
  const [meta, setMeta] = useState<ModelMeta | null>(null);
  const [bench, setBench] = useState<RecognitionBenchmark | null>(null);
  const [equityRate, setEquityRate] = useState<number | null>(null);
  const [running, setRunning] = useState(false);
  const [history, setHistory] = useState<BenchmarkResult[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void detectCapabilities().then(setCaps);
    void cacheSummary().then(setCaches);
    void cachedModelBytes().then(setModelBytes);
    void fetchModelMeta().then(setMeta);
    void listBenchmarks().then(setHistory);
  }, []);

  const run = async (): Promise<void> => {
    setRunning(true);
    setError(null);
    try {
      const client = getVisionClient();
      if (classifier === 'onnx') await client.setClassifier('onnx');
      const b = await client.benchmark(3);
      // Equity engine throughput: exact enumeration of a flop spot, timed on the main thread.
      const t0 = performance.now();
      const r = calculateEquity({
        players: [
          { label: 'a', kind: 'hand', cards: [48, 44] },
          { label: 'b', kind: 'hand', cards: [41, 37] },
        ],
        board: [20, 9, 3],
        mode: 'exact',
      });
      const rate = (r.trials * 2) / ((performance.now() - t0) / 1000);
      setEquityRate(rate);
      setBench(b);
      const result = toBenchmarkResult(b, rate);
      await saveBenchmark(result);
      setHistory(await listBenchmarks());
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setRunning(false);
    }
  };

  const stageEntries = Object.entries(stats.stageMs).filter(([k]) => k !== 'total') as [
    string,
    number,
  ][];

  return (
    <div>
      <PageHeader
        title="Diagnostics"
        description="Measured values from this device and browser. Fields show “—” until a real measurement exists."
      />
      <div className="grid gap-4 xl:grid-cols-2">
        <Panel>
          <PanelHeader
            title="Live pipeline"
            meta={stats.lastStatus ? <Badge>{stats.lastStatus}</Badge> : 'no frames yet'}
          />
          <div className="grid grid-cols-2 gap-4 px-4 py-4 sm:grid-cols-3">
            <Metric
              label="Camera"
              value={
                stats.cameraResolution
                  ? `${stats.cameraResolution.width}×${stats.cameraResolution.height}`
                  : '—'
              }
              hint={stats.cameraLabel ?? undefined}
            />
            <Metric
              label="Analysis rate"
              value={stats.processedFps != null ? stats.processedFps.toFixed(1) : '—'}
              unit="fps"
            />
            <Metric label="Latency" value={ms(stats.latencyMs)} />
            <Metric label="Frames processed" value={stats.processed} />
            <Metric
              label="Dropped frames"
              value={stats.dropped}
              tone={stats.dropped ? 'warning' : 'default'}
            />
            <Metric
              label="Mean confidence"
              value={stats.meanConfidence != null ? pct(stats.meanConfidence, 0) : '—'}
            />
            <Metric
              label="Backend"
              value={classifier === 'onnx' ? 'ONNX · WASM' : 'JS worker'}
              hint={classifier === 'onnx' ? '1 thread, SIMD if available' : 'template NCC'}
            />
            <Metric
              label="Model"
              value={classifier === 'onnx' ? (meta?.version ?? '—') : 'template-ncc-1'}
              hint={
                classifier === 'onnx' ? formatBytes(modelBytes) + ' cached' : 'generated at runtime'
              }
            />
            <Metric label="OCR (Tesseract)" value={ms(stats.ocrMs)} hint="last run" />
          </div>
          {stageEntries.length > 0 && (
            <div className="border-t border-line px-4 py-4">
              <BarList
                items={stageEntries.map(([k, v]) => ({ label: k, value: v }))}
                format={(v) => ms(v)}
              />
            </div>
          )}
          {stats.lastQuality && (
            <div className="flex flex-wrap gap-3 border-t border-line px-4 py-3 font-mono text-[11.5px] text-muted">
              <span>brightness {stats.lastQuality.brightness}</span>
              <span>contrast {stats.lastQuality.contrast}</span>
              <span>sharpness {stats.lastQuality.sharpness}</span>
              <span>glare {pct(stats.lastQuality.glareFraction, 2)}</span>
            </div>
          )}
        </Panel>

        <Panel>
          <PanelHeader
            title="Benchmark (synthetic fixtures)"
            meta={
              <Button
                size="sm"
                variant="primary"
                icon={
                  running ? <Loader2 size={14} className="animate-spin" /> : <Gauge size={14} />
                }
                disabled={running}
                onClick={() => void run()}
              >
                {running ? 'Running…' : 'Run benchmark'}
              </Button>
            }
          />
          <div className="space-y-4 px-4 py-4">
            <p className="text-[12px] leading-relaxed text-muted">
              Renders original synthetic scenes under {BENCHMARK_CONDITIONS.length} capture
              conditions, runs the full pipeline in the vision worker with the active classifier (
              {classifier}), and scores against ground truth. Results apply to synthetic inputs
              only.
            </p>
            {error && <p className="text-[12.5px] text-error">{error}</p>}
            {bench && (
              <>
                <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                  <Metric
                    label="Card accuracy"
                    value={pct(bench.totals.cardAccuracy)}
                    tone="success"
                  />
                  <Metric
                    label="Misreads"
                    value={pct(bench.totals.misreadRate)}
                    tone={bench.totals.misreadRate > 0 ? 'warning' : 'default'}
                  />
                  <Metric label="Unidentified" value={pct(bench.totals.unidentifiedRate)} />
                  <Metric
                    label="Latency p50/p95"
                    value={`${Math.round(bench.totals.latencyP50Ms)}/${Math.round(bench.totals.latencyP95Ms)}`}
                    unit="ms"
                  />
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[460px] text-left text-[12px]">
                    <thead className="text-faint">
                      <tr className="border-b border-line">
                        <th className="py-1.5 font-medium">Condition</th>
                        <th className="py-1.5 font-medium">Screen</th>
                        <th className="py-1.5 font-medium">Cards ✓</th>
                        <th className="py-1.5 font-medium">✗</th>
                        <th className="py-1.5 font-medium">?</th>
                        <th className="py-1.5 font-medium">Pot</th>
                        <th className="py-1.5 text-right font-medium">ms</th>
                      </tr>
                    </thead>
                    <tbody className="font-mono text-muted">
                      {bench.conditions.map((c) => (
                        <tr key={c.id} className="border-b border-line/60">
                          <td className="py-1.5 font-sans text-text">{c.label}</td>
                          <td>
                            {c.screenDetected}/{c.frames}
                          </td>
                          <td className="text-success">
                            {c.cardsCorrect}/{c.cardsTruth}
                          </td>
                          <td className={c.cardsWrong ? 'text-error' : ''}>{c.cardsWrong}</td>
                          <td>{c.cardsUnidentified + c.cardsMissed}</td>
                          <td>
                            {c.potCorrect}/{c.frames}
                          </td>
                          <td className="text-right">
                            {Math.round(
                              c.latencies.reduce((a, b) => a + b, 0) / c.latencies.length,
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {equityRate && (
                  <p className="font-mono text-[11.5px] text-muted">
                    Equity engine: {Math.round(equityRate).toLocaleString()} hand evaluations/s
                    (exact flop enumeration, main thread)
                  </p>
                )}
                <Button
                  size="sm"
                  variant="secondary"
                  icon={<Download size={14} />}
                  onClick={() =>
                    downloadText(
                      `rivervanta-benchmark-${Date.now()}.json`,
                      JSON.stringify(
                        {
                          benchmark: bench,
                          environment: {
                            userAgent: navigator.userAgent,
                            cores: navigator.hardwareConcurrency,
                          },
                        },
                        null,
                        2,
                      ),
                    )
                  }
                >
                  Export results
                </Button>
              </>
            )}
            {history.length > 0 && (
              <details>
                <summary className="cursor-pointer text-[12px] text-muted">
                  Previous runs on this device ({history.length})
                </summary>
                <ul className="mt-2 space-y-1 font-mono text-[11px] text-faint">
                  {history.map((h) => (
                    <li key={h.id}>
                      {new Date(h.createdAt).toLocaleString()} · {h.environment.classifier} · acc{' '}
                      {pct(h.metrics.find((m) => m.name === 'Card accuracy')?.value ?? 0)} · p95{' '}
                      {Math.round(
                        h.metrics.find((m) => m.name === 'Frame latency (p95)')?.value ?? 0,
                      )}{' '}
                      ms
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        </Panel>

        <Panel>
          <PanelHeader title="Browser capabilities" />
          <ul className="divide-y divide-line">
            {(caps ?? []).map((c) => (
              <li
                key={c.id}
                className="flex items-center justify-between gap-3 px-4 py-2.5 text-[12.5px]"
              >
                <span className="flex items-center gap-2 text-text">
                  <StatusDot
                    tone={
                      c.available === null
                        ? 'idle'
                        : c.available
                          ? 'ok'
                          : c.required
                            ? 'error'
                            : 'warn'
                    }
                  />
                  {c.label}
                </span>
                <span
                  className={cn(
                    'truncate text-right text-muted',
                    c.available === false && 'text-warning',
                  )}
                >
                  {c.detail ?? (c.available ? 'yes' : 'no')}
                </span>
              </li>
            ))}
            {!caps && <li className="px-4 py-4 text-[12.5px] text-muted">Detecting…</li>}
          </ul>
        </Panel>

        <Panel>
          <PanelHeader title="Offline & cache status" />
          <div className="space-y-3 px-4 py-4 text-[12.5px]">
            <div className="grid grid-cols-3 gap-4">
              <Metric
                label="Service worker"
                value={swRegistered ? 'active' : 'inactive'}
                tone={swRegistered ? 'success' : 'default'}
              />
              <Metric
                label="Offline shell"
                value={offlineReady ? 'ready' : swRegistered ? 'installed' : '—'}
              />
              <Metric label="Network" value={online ? 'online' : 'offline'} />
            </div>
            <ul className="space-y-1 font-mono text-[11.5px] text-muted">
              {caches.length ? (
                caches.map((c) => (
                  <li key={c.name}>
                    {c.name} · {c.entries} entries
                  </li>
                ))
              ) : (
                <li>No Cache Storage buckets.</li>
              )}
            </ul>
            <div className="flex items-start gap-2 rounded-lg border border-line bg-bg/40 p-3 text-[11.5px] leading-relaxed text-muted">
              <FlaskConical size={14} className="mt-0.5 shrink-0 text-accent-2" />
              <p>
                WebGPU is detected but not used for inference: the learned classifier is a{' '}
                {typeof meta?.training?.parameters === 'number'
                  ? `${(meta.training.parameters / 1e6).toFixed(2)} M-parameter`
                  : 'small'}{' '}
                CNN applied to a handful of crops per frame, where GPU dispatch overhead is expected
                to dominate. WebAssembly is the measured, dependable path; a WebGPU comparison is on
                the roadmap.
              </p>
            </div>
          </div>
        </Panel>
      </div>
    </div>
  );
}
