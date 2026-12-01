import { Camera, CameraOff, Crosshair, Info, Pause, Play, Save, SwitchCamera } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  TemporalTracker,
  frameObservationFrom,
  reconstructHand,
  type TemporalSnapshot,
} from '@rivervanta/game-state';
import {
  cardToInt,
  createId,
  formatCard,
  type FrameObservation,
  type Quad,
  type RecognitionResult,
} from '@rivervanta/shared';
import {
  Badge,
  Button,
  Metric,
  Panel,
  PanelHeader,
  SectionLabel,
  StatusDot,
  cn,
} from '@rivervanta/ui';
import { PageHeader } from '../components/AppShell';
import { CalibrationEditor, DEFAULT_QUAD, type NormQuad } from '../components/CalibrationEditor';
import { DetectionOverlay } from '../components/DetectionOverlay';
import { IssueList, StatusBadge, TableSummary } from '../components/RecognitionPanel';
import { EquityBar } from '../components/charts';
import {
  CAMERA_ERROR_COPY,
  CameraError,
  listCameras,
  mapCameraError,
  startCamera,
  stopStream,
} from '../lib/camera';
import { saveSession } from '../lib/db';
import { analyseLab } from '../lib/equity-client';
import { ms, pct } from '../lib/format';
import { Link } from '../lib/router';
import { useRuntimeStats } from '../lib/runtime-stats';
import { PRESETS, useSettings } from '../lib/settings';
import { getVisionClient, grabFrame } from '../lib/vision-client';

type Phase = 'idle' | 'starting' | 'running' | 'paused' | 'error';

interface LiveEquity {
  readonly key: string;
  readonly equity: number;
  readonly win: number;
  readonly tie: number;
  readonly lose: number;
  readonly opponents: number;
  readonly method: string;
}

export default function Scanner() {
  const settings = useSettings();
  const stats = useRuntimeStats();
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const loopRef = useRef<{ stop: () => void } | null>(null);
  const trackerRef = useRef(new TemporalTracker());
  const framesRef = useRef<FrameObservation[]>([]);
  const [phase, setPhase] = useState<Phase>('idle');
  const [error, setError] = useState<CameraError | null>(null);
  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([]);
  const [result, setResult] = useState<RecognitionResult | null>(null);
  const [snapshot, setSnapshot] = useState<TemporalSnapshot | null>(null);
  const [calibrating, setCalibrating] = useState(false);
  const [draftQuad, setDraftQuad] = useState<NormQuad>(settings.calibration ?? DEFAULT_QUAD);
  const [liveEq, setLiveEq] = useState<LiveEquity | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const preset = PRESETS[settings.preset];

  const stop = useCallback(() => {
    loopRef.current?.stop();
    loopRef.current = null;
    stopStream(streamRef.current);
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setPhase('idle');
  }, []);

  const runLoop = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    const client = getVisionClient();
    let active = true;
    let frameId = 0;
    let last = 0;
    let handle = 0;
    const times: number[] = [];
    const interval = 1000 / preset.targetFps;
    const hasRvfc = 'requestVideoFrameCallback' in HTMLVideoElement.prototype;
    const schedule = (): void => {
      if (!active) return;
      if (hasRvfc) handle = video.requestVideoFrameCallback(tick);
      else handle = requestAnimationFrame(() => tick(performance.now()));
    };
    const tick = (now: number): void => {
      if (!active) return;
      if (now - last >= interval && video.readyState >= 2 && video.videoWidth > 0) {
        if (client.isBusy) {
          client.dropped++;
          stats.update({ dropped: client.dropped });
        } else {
          last = now;
          const t0 = performance.now();
          void grabFrame(video, preset.maxSide).then(async (frame) => {
            const res = await client.process(
              frame,
              { frameId: ++frameId, timestamp: Date.now(), mediaTime: null, source: 'camera' },
              {
                maxSide: preset.maxSide,
                rectifiedScale: preset.rectifiedScale,
                calibration: (useSettings.getState().calibration as Quad | null) ?? null,
                retrospective: useSettings.getState().retrospectiveReader,
              },
            );
            if (!res || !active) return;
            const latency = performance.now() - t0;
            times.push(performance.now());
            while (times.length && times[0]! < performance.now() - 3000) times.shift();
            const r = res.result;
            setResult(r);
            const snap = trackerRef.current.push(r);
            setSnapshot(snap);
            framesRef.current.push(frameObservationFrom(r));
            if (framesRef.current.length > 1200)
              framesRef.current.splice(0, framesRef.current.length - 1200);
            const ids = r.cards.filter((c) => c.status === 'identified');
            stats.update({
              processed: client.processed,
              dropped: client.dropped,
              latencyMs: latency,
              processedFps: times.length / 3,
              stageMs: { ...r.timings, transfer: res.transferMs },
              lastStatus: r.status,
              lastQuality: r.quality,
              meanConfidence: ids.length
                ? ids.reduce((a, c) => a + c.confidence.score, 0) / ids.length
                : null,
            });
          });
        }
      }
      schedule();
    };
    schedule();
    loopRef.current = {
      stop: () => {
        active = false;
        if (hasRvfc) video.cancelVideoFrameCallback(handle);
        else cancelAnimationFrame(handle);
      },
    };
  }, [preset, stats]);

  const start = useCallback(
    async (deviceId: string | null = settings.deviceId) => {
      setError(null);
      setPhase('starting');
      try {
        stop();
        setPhase('starting');
        const stream = await startCamera({
          deviceId,
          facingMode: settings.facingMode,
          resolution: settings.resolution,
        });
        streamRef.current = stream;
        const video = videoRef.current!;
        video.srcObject = stream;
        await video.play();
        const track = stream.getVideoTracks()[0];
        const s = track?.getSettings();
        stats.update({
          cameraResolution:
            s?.width && s.height
              ? { width: s.width, height: s.height }
              : { width: video.videoWidth, height: video.videoHeight },
          cameraLabel: track?.label ?? null,
          frameRate: s?.frameRate ?? null,
        });
        setCameras(await listCameras());
        trackerRef.current.reset();
        framesRef.current = [];
        setSaved(null);
        setPhase('running');
        runLoop();
      } catch (e) {
        stopStream(streamRef.current);
        streamRef.current = null;
        setError(mapCameraError(e));
        setPhase('error');
      }
    },
    [settings.deviceId, settings.facingMode, settings.resolution, stop, runLoop, stats],
  );

  // Release the camera when leaving the screen or backgrounding the app.
  useEffect(() => {
    const onVis = (): void => {
      if (document.hidden && streamRef.current) {
        loopRef.current?.stop();
        loopRef.current = null;
        stopStream(streamRef.current);
        streamRef.current = null;
        setPhase('paused');
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      loopRef.current?.stop();
      stopStream(streamRef.current);
    };
  }, []);

  const table = snapshot?.table ?? null;
  const controlled = result?.screen.controlledScene === true;

  // Live analysis is computed ONLY for the verified controlled simulator.
  const eqKey = useMemo(() => {
    if (!controlled || !table) return null;
    const hero = table.players.find((p) => p.isHero);
    const heroCards = hero?.holeCards.filter((h) => h.status === 'identified' && h.card) ?? [];
    if (heroCards.length !== 2) return null;
    const board = table.board.filter((b) => b.status === 'identified' && b.card);
    if (![0, 3, 4, 5].includes(board.length)) return null;
    const opponents = table.players.filter(
      (p) => !p.isHero && (p.status === 'active' || p.status === 'all-in'),
    ).length;
    if (opponents === 0) return null;
    return JSON.stringify({
      h: heroCards.map((h) => cardToInt(h.card!)),
      b: board.map((b) => cardToInt(b.card!)),
      o: opponents,
    });
  }, [controlled, table]);

  useEffect(() => {
    if (!eqKey || liveEq?.key === eqKey) return;
    const { h, b, o } = JSON.parse(eqKey) as { h: number[]; b: number[]; o: number };
    let live = true;
    void analyseLab({
      variant: 'nlhe',
      hero: h,
      board: b,
      villains: Array.from({ length: o }, (_, i) => ({
        label: `Opponent ${i + 1}`,
        range: 'random',
        hand: null,
      })),
      trials: 6000,
      seed: 7,
      mode: 'auto',
      foldEquity: 0,
    }).then((r) => {
      if (!live) return;
      const p = r.equity.players[0]!;
      setLiveEq({
        key: eqKey,
        equity: p.equity,
        win: p.win,
        tie: p.tie,
        lose: p.lose,
        opponents: o,
        method: r.equity.method,
      });
    });
    return () => {
      live = false;
    };
  }, [eqKey, liveEq?.key]);

  const save = async (): Promise<void> => {
    const frames = framesRef.current;
    const hand = reconstructHand(frames, { source: 'camera' });
    const id = createId('session');
    await saveSession({
      id,
      kind: 'camera',
      createdAt: new Date().toISOString(),
      title: `Camera session · ${frames.length} frames`,
      variant: hand.variant,
      status: hand.completeness,
      meanConfidence: (() => {
        const v = frames.map((f) => f.meanConfidence).filter((x): x is number => x !== null);
        return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
      })(),
      recognizedCards: [...hand.board, ...hand.players.flatMap((p) => p.holeCards)]
        .filter((c) => c.card)
        .map((c) => formatCard(c.card!)),
      missing: hand.missing,
      observations: frames.length,
      hand,
      frames,
    });
    setSaved(id);
  };

  const mediaSize = stats.cameraResolution ?? { width: 1280, height: 720 };

  return (
    <div>
      <PageHeader
        title="Vision Scanner"
        description="Aim the rear camera at a RiverVanta Display (Simulation Lab › Display) on another screen. Frames are analysed on this device in a background worker."
        actions={
          phase === 'running' ? (
            <>
              <Button
                variant={calibrating ? 'primary' : 'secondary'}
                size="md"
                icon={<Crosshair size={16} />}
                onClick={() => setCalibrating((c) => !c)}
              >
                {calibrating ? 'Done' : 'Calibrate'}
              </Button>
              <Button
                variant="secondary"
                icon={<Save size={16} />}
                disabled={framesRef.current.length === 0}
                onClick={() => void save()}
              >
                Save
              </Button>
              <Button variant="danger" icon={<CameraOff size={16} />} onClick={stop}>
                Stop
              </Button>
            </>
          ) : null
        }
      />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="space-y-3">
          <div className="relative aspect-[4/3] w-full overflow-hidden rounded-2xl border border-line bg-black sm:aspect-video">
            <video
              ref={videoRef}
              playsInline
              muted
              className={cn(
                'absolute inset-0 h-full w-full object-contain',
                phase !== 'running' && 'opacity-0',
              )}
              aria-label="Camera preview"
            />
            {phase === 'running' && settings.showOverlays && !calibrating && (
              <DetectionOverlay
                result={result}
                showLabels={settings.showLabels}
                calibration={settings.calibration}
              />
            )}
            {phase === 'running' && calibrating && (
              <CalibrationEditor
                quad={draftQuad}
                onChange={(q) => setDraftQuad(q)}
                mediaSize={mediaSize}
              />
            )}
            {phase === 'running' && !result?.screen.quad && !calibrating && (
              <div className="pointer-events-none absolute inset-0">
                <div className="rv-scanline absolute inset-x-0 top-0" />
                {[
                  'left-[8%] top-[10%] border-l-2 border-t-2',
                  'right-[8%] top-[10%] border-r-2 border-t-2',
                  'bottom-[10%] right-[8%] border-b-2 border-r-2',
                  'bottom-[10%] left-[8%] border-b-2 border-l-2',
                ].map((c) => (
                  <span
                    key={c}
                    className={cn('absolute size-8 rounded-[3px] border-accent-2/70', c)}
                  />
                ))}
                <div className="absolute inset-x-0 bottom-3 mx-auto w-fit rounded-full border border-line bg-bg/80 px-3 py-1.5 text-[12px] text-muted backdrop-blur">
                  Fit all four corner markers inside the frame
                </div>
              </div>
            )}
            {phase !== 'running' && (
              <div className="absolute inset-0 grid place-items-center p-6 text-center">
                {phase === 'error' && error ? (
                  <div className="max-w-sm" role="alert">
                    <CameraOff className="mx-auto text-error" size={28} />
                    <div className="mt-3 text-[15px] font-medium text-text">
                      {CAMERA_ERROR_COPY[error.kind].title}
                    </div>
                    <p className="mt-1 text-[13px] text-muted">
                      {CAMERA_ERROR_COPY[error.kind].body}
                    </p>
                    <Button className="mt-4" variant="primary" onClick={() => void start()}>
                      Try again
                    </Button>
                    <p className="mt-3 text-[12px] text-faint">
                      No camera?{' '}
                      <Link
                        href="/analyzer?demo=1"
                        className="text-muted underline underline-offset-2"
                      >
                        Run the synthetic demo
                      </Link>{' '}
                      instead.
                    </p>
                  </div>
                ) : (
                  <div className="max-w-sm">
                    <Camera className="mx-auto text-accent-2" size={28} />
                    <div className="mt-3 text-[15px] font-medium text-text">
                      {phase === 'paused' ? 'Camera paused' : 'Camera is off'}
                    </div>
                    <p className="mt-1 text-[13px] text-muted">
                      {phase === 'paused'
                        ? 'The camera was released while the app was in the background.'
                        : 'RiverVanta asks for camera access only when you start scanning.'}
                    </p>
                    <Button
                      className="mt-4"
                      variant="primary"
                      size="lg"
                      icon={phase === 'paused' ? <Play size={17} /> : <Camera size={17} />}
                      disabled={phase === 'starting'}
                      onClick={() => void start()}
                    >
                      {phase === 'starting'
                        ? 'Starting…'
                        : phase === 'paused'
                          ? 'Resume'
                          : 'Start camera'}
                    </Button>
                  </div>
                )}
              </div>
            )}
          </div>

          {calibrating && (
            <Panel className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <p className="text-[12.5px] text-muted">
                Drag the four handles onto the display's corner markers. Used only when markers are
                not detected automatically.
              </p>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    settings.set({ calibration: null });
                    setDraftQuad(DEFAULT_QUAD);
                  }}
                >
                  Clear
                </Button>
                <Button
                  size="sm"
                  variant="primary"
                  onClick={() => {
                    settings.set({ calibration: draftQuad });
                    setCalibrating(false);
                  }}
                >
                  Save calibration
                </Button>
              </div>
            </Panel>
          )}

          <Panel className="grid grid-cols-3 gap-4 px-4 py-3 sm:grid-cols-6">
            <Metric
              label="Analysis"
              value={stats.processedFps != null ? stats.processedFps.toFixed(1) : '—'}
              unit="fps"
              hint={`target ${preset.targetFps}`}
            />
            <Metric label="Latency" value={ms(stats.latencyMs)} hint="grab → result" />
            <Metric
              label="Dropped"
              value={stats.dropped}
              hint="busy skips"
              tone={stats.dropped > 0 ? 'warning' : 'default'}
            />
            <Metric
              label="Tracking"
              value={snapshot ? pct(snapshot.stability, 0) : '—'}
              hint={`${snapshot?.framesObserved ?? 0} frames`}
            />
            <Metric
              label="Camera"
              value={
                stats.cameraResolution
                  ? `${stats.cameraResolution.width}×${stats.cameraResolution.height}`
                  : '—'
              }
              hint={stats.frameRate ? `${Math.round(stats.frameRate)} fps` : undefined}
            />
            <Metric
              label="Screen"
              value={result ? result.screen.status : '—'}
              hint={
                result?.screen.controlledScene
                  ? `session ${result.screen.sessionCode}`
                  : 'unverified'
              }
              tone={result?.screen.controlledScene ? 'success' : 'default'}
            />
          </Panel>

          {phase === 'running' && cameras.length > 1 && (
            <div className="flex items-center gap-2">
              <SwitchCamera size={15} className="text-muted" />
              <label htmlFor="cam" className="sr-only">
                Camera
              </label>
              <select
                id="cam"
                className="h-10 min-w-0 flex-1 rounded-lg border border-line bg-bg-2 px-3 text-[13px] text-text"
                value={settings.deviceId ?? ''}
                onChange={(e) => {
                  const id = e.target.value || null;
                  settings.set({ deviceId: id });
                  void start(id);
                }}
              >
                <option value="">
                  Default ({settings.facingMode === 'environment' ? 'rear' : 'front'})
                </option>
                {cameras.map((c, i) => (
                  <option key={c.deviceId} value={c.deviceId}>
                    {c.label || `Camera ${i + 1}`}
                  </option>
                ))}
              </select>
              <Button size="sm" variant="ghost" icon={<Pause size={14} />} onClick={stop}>
                Stop
              </Button>
            </div>
          )}
        </div>

        <div className="space-y-4">
          <Panel>
            <PanelHeader
              title="Observation"
              meta={result ? <StatusBadge status={result.status} /> : <span>waiting</span>}
            />
            <div className="space-y-4 px-4 py-4">
              {table ? (
                <TableSummary table={table} />
              ) : (
                <p className="text-[13px] text-muted">
                  {phase === 'running'
                    ? 'Searching for a calibrated display…'
                    : 'Start the camera to begin. Stable values appear after several consistent frames.'}
                </p>
              )}
              {result && result.cards.length > 0 && !table && (
                <p className="text-[12px] text-muted">
                  {result.cards.length} card-shaped regions seen without a calibrated display;
                  positions are unknown.
                </p>
              )}
              <IssueList
                issues={[
                  ...(snapshot?.issues ?? []),
                  ...(result?.issues.filter((i) => i.severity === 'info') ?? []),
                ].slice(0, 6)}
              />
              {result && result.quality.flags.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {result.quality.flags.map((f) => (
                    <Badge key={f} tone="warning">
                      {f}
                    </Badge>
                  ))}
                </div>
              )}
              {saved && (
                <p className="text-[12.5px] text-success">
                  Saved.{' '}
                  <Link
                    href={`/history?id=${encodeURIComponent(saved)}`}
                    className="underline underline-offset-2"
                  >
                    Open in history
                  </Link>
                </p>
              )}
            </div>
          </Panel>

          <Panel>
            <PanelHeader
              title="Live analysis"
              meta={
                controlled ? (
                  <Badge tone="accent">Controlled simulator</Badge>
                ) : (
                  <Badge>Disabled</Badge>
                )
              }
            />
            <div className="px-4 py-4">
              {controlled ? (
                liveEq && liveEq.key === eqKey ? (
                  <div>
                    <SectionLabel>
                      Hero equity vs {liveEq.opponents} random hand{liveEq.opponents > 1 ? 's' : ''}
                    </SectionLabel>
                    <div className="mt-2 font-mono text-3xl tabular-nums text-text">
                      {pct(liveEq.equity)}
                    </div>
                    <EquityBar
                      className="mt-3"
                      win={liveEq.win}
                      tie={liveEq.tie}
                      lose={liveEq.lose}
                    />
                    <p className="mt-3 text-[12px] leading-relaxed text-muted">
                      Showdown equity only ({liveEq.method}); it is not a recommended action.
                      Compare decisions and ranges in the{' '}
                      <Link href="/lab" className="text-text underline underline-offset-2">
                        Simulation Lab
                      </Link>
                      .
                    </p>
                  </div>
                ) : (
                  <p className="text-[13px] text-muted">
                    Waiting for stable hero cards and a valid board…
                  </p>
                )
              ) : (
                <div className="flex gap-2.5 text-[12.5px] leading-relaxed text-muted">
                  <Info size={15} className="mt-0.5 shrink-0 text-accent-2" />
                  <p>
                    Live analysis is available only when the RiverVanta controlled-simulator
                    signature is decoded. Other footage is supported for recognition diagnostics and
                    retrospective review.
                  </p>
                </div>
              )}
            </div>
          </Panel>

          <Panel className="px-4 py-3">
            <div className="flex items-center gap-2 text-[12px] text-muted">
              <StatusDot
                tone={phase === 'running' ? 'active' : 'idle'}
                pulse={phase === 'running'}
              />
              {phase === 'running'
                ? `Analysing with ${stats.classifier === 'onnx' ? 'learned CNN' : 'classical CV'} · ${preset.label}`
                : 'Idle'}
            </div>
          </Panel>
        </div>
      </div>
    </div>
  );
}
