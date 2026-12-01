import {
  ChevronLeft,
  ChevronRight,
  Download,
  FileUp,
  Film,
  ImageIcon,
  Loader2,
  Pause,
  Play,
  PlayCircle,
  Save,
  ScanSearch,
  Square,
  Type,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { calculateEquity } from '@rivervanta/poker';
import { frameObservationFrom, reconstructHand } from '@rivervanta/game-state';
import {
  cardToInt,
  createId,
  formatCard,
  makeConfidence,
  type Card,
  type CardObservation,
  type CompletedHand,
  type RecognitionResult,
  type SlotId,
} from '@rivervanta/shared';
import {
  Badge,
  Button,
  ConfidenceMeter,
  Panel,
  PanelHeader,
  SectionLabel,
  cn,
} from '@rivervanta/ui';
import { PageHeader } from '../components/AppShell';
import { CardPicker } from '../components/CardPicker';
import { DetectionOverlay } from '../components/DetectionOverlay';
import { PlayingCard } from '../components/PlayingCard';
import { IssueList, StatusBadge, TableSummary } from '../components/RecognitionPanel';
import { LineChart } from '../components/charts';
import { saveSession } from '../lib/db';
import { demoHandStates, renderDemoFrames } from '../lib/demo';
import { cardLabel, downloadText, ms, pct } from '../lib/format';
import { Link, useSearchParam } from '../lib/router';
import { useRuntimeStats } from '../lib/runtime-stats';
import { PRESETS, useSettings } from '../lib/settings';
import { getVisionClient, grabFrame } from '../lib/vision-client';

type Source =
  | { kind: 'video'; name: string; url: string }
  | { kind: 'images'; name: string; items: { name: string; url: string }[] }
  | { kind: 'demo'; name: string; frames: ImageData[] };

interface AnalyzedFrame {
  readonly key: string;
  readonly t: number;
  readonly result: RecognitionResult;
}

const FRAME_STEP = 1 / 30;

function applyCorrection(result: RecognitionResult, slot: SlotId, card: Card): RecognitionResult {
  const fix = (o: CardObservation): CardObservation =>
    o.slot === slot
      ? {
          ...o,
          card,
          status: 'identified',
          provenance: 'user-corrected',
          confidence: makeConfidence(1, { corrected: 1 }),
        }
      : o;
  const table = result.table
    ? {
        ...result.table,
        board: result.table.board.map(fix),
        players: result.table.players.map((p) => ({ ...p, holeCards: p.holeCards.map(fix) })),
      }
    : null;
  return { ...result, cards: result.cards.map(fix), table };
}

function timeOf(t: number): string {
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s.toFixed(2).padStart(5, '0')}`;
}

export default function Analyzer() {
  const demoParam = useSearchParam('demo');
  const settings = useSettings();
  const stats = useRuntimeStats();
  const preset = PRESETS[settings.preset];
  const [source, setSource] = useState<Source | null>(null);
  const [index, setIndex] = useState(0);
  const [frames, setFrames] = useState<Map<string, AnalyzedFrame>>(new Map());
  const [current, setCurrent] = useState<AnalyzedFrame | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [correcting, setCorrecting] = useState<SlotId | null>(null);
  const [savedId, setSavedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ocr, setOcr] = useState<{ text: string; confidence: number; ms: number } | null>(null);
  const [ocrBusy, setOcrBusy] = useState(false);
  const cancelRef = useRef(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const reset = (): void => {
    setFrames(new Map());
    setCurrent(null);
    setIndex(0);
    setSavedId(null);
    setOcr(null);
    setError(null);
    setTime(0);
  };

  const loadFiles = useCallback((files: FileList | File[]) => {
    const list = [...files];
    const video = list.find((f) => f.type.startsWith('video/'));
    const images = list.filter((f) => f.type.startsWith('image/'));
    reset();
    if (video) {
      setSource({ kind: 'video', name: video.name, url: URL.createObjectURL(video) });
    } else if (images.length) {
      setSource({
        kind: 'images',
        name: images.length === 1 ? images[0]!.name : `${images.length} images`,
        items: images.map((f) => ({ name: f.name, url: URL.createObjectURL(f) })),
      });
    } else {
      setError(
        'Unsupported file type. Choose an image (PNG, JPEG, WebP) or a video (MP4, WebM, MOV).',
      );
    }
  }, []);

  const loadDemo = useCallback(() => {
    reset();
    setBusy(true);
    // Rendering ~20 frames takes a moment; yield so the spinner paints first.
    setTimeout(() => {
      const framesData = renderDemoFrames(demoHandStates()).map((f) => f.image);
      setSource({ kind: 'demo', name: 'Synthetic demonstration hand', frames: framesData });
      setBusy(false);
    }, 30);
  }, []);

  useEffect(() => {
    if (demoParam && !source) loadDemo();
  }, [demoParam, source, loadDemo]);

  // Revoke object URLs when the source changes.
  useEffect(() => {
    return () => {
      if (!source) return;
      if (source.kind === 'video') URL.revokeObjectURL(source.url);
      if (source.kind === 'images') source.items.forEach((i) => URL.revokeObjectURL(i.url));
    };
  }, [source]);

  const frameCount =
    source?.kind === 'images'
      ? source.items.length
      : source?.kind === 'demo'
        ? source.frames.length
        : 0;
  const frameKey = source?.kind === 'video' ? `t${time.toFixed(3)}` : `i${index}`;

  // Draw demo frames to the canvas.
  useEffect(() => {
    if (source?.kind !== 'demo' || !canvasRef.current) return;
    const f = source.frames[index];
    if (!f) return;
    const c = canvasRef.current;
    c.width = f.width;
    c.height = f.height;
    c.getContext('2d')!.putImageData(f, 0, 0);
  }, [source, index]);

  const analyseCurrent = useCallback(async (): Promise<AnalyzedFrame | null> => {
    if (!source) return null;
    const client = getVisionClient();
    let input: ImageBitmap | ImageData;
    let mediaTime: number | null;
    if (source.kind === 'demo') {
      const f = source.frames[index]!;
      input = new ImageData(new Uint8ClampedArray(f.data), f.width, f.height);
      mediaTime = index;
    } else if (source.kind === 'video') {
      const v = videoRef.current!;
      if (v.readyState < 2) return null;
      input = await grabFrame(v, preset.maxSide);
      mediaTime = v.currentTime;
    } else {
      const img = imgRef.current!;
      if (!img.complete || img.naturalWidth === 0)
        await new Promise((r) => img.addEventListener('load', r, { once: true }));
      input = await grabFrame(img, preset.maxSide);
      mediaTime = index;
    }
    const t0 = performance.now();
    const res = await client.process(
      input,
      {
        frameId: Math.round((mediaTime ?? 0) * 1000),
        timestamp: Math.round((mediaTime ?? 0) * 1000),
        mediaTime,
        source: source.kind === 'demo' ? 'synthetic' : source.kind === 'video' ? 'video' : 'image',
      },
      {
        maxSide: preset.maxSide,
        rectifiedScale: preset.rectifiedScale,
        calibration: null,
        retrospective: true,
        wait: true,
      },
    );
    if (!res) return null;
    stats.update({
      latencyMs: performance.now() - t0,
      stageMs: { ...res.result.timings, transfer: res.transferMs },
      lastStatus: res.result.status,
      lastQuality: res.result.quality,
    });
    const key = source.kind === 'video' ? `t${(mediaTime ?? 0).toFixed(3)}` : `i${index}`;
    const af: AnalyzedFrame = { key, t: mediaTime ?? 0, result: res.result };
    setFrames((m) => new Map(m).set(key, af));
    setCurrent(af);
    return af;
  }, [source, index, preset, stats]);

  // Auto-analyse the visible still frame.
  useEffect(() => {
    if (!source || playing || busy) return;
    const existing = frames.get(frameKey);
    if (existing) {
      setCurrent(existing);
      return;
    }
    const id = setTimeout(() => void analyseCurrent(), source.kind === 'video' ? 120 : 0);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source, frameKey, playing, busy]);

  /**
   * Seeks and resolves once the target frame is presented. requestVideoFrameCallback does
   * not fire when a seek lands on the frame already shown, so a short timeout backs it up.
   */
  const seek = (t: number): Promise<void> =>
    new Promise((resolve) => {
      const v = videoRef.current!;
      const target = Math.min(Math.max(0, t), v.duration || 0);
      if (Math.abs(v.currentTime - target) < 1e-3 && v.readyState >= 2) {
        resolve();
        return;
      }
      let settled = false;
      const finish = (): void => {
        if (settled) return;
        settled = true;
        resolve();
      };
      v.addEventListener(
        'seeked',
        () => {
          if ('requestVideoFrameCallback' in v) v.requestVideoFrameCallback(() => finish());
          setTimeout(finish, 250);
        },
        { once: true },
      );
      setTimeout(finish, 3000);
      v.currentTime = target;
    });

  const analyseAll = async (): Promise<void> => {
    if (!source) return;
    cancelRef.current = false;
    setBusy(true);
    setProgress(0);
    try {
      if (source.kind === 'video') {
        const v = videoRef.current!;
        v.pause();
        const step = Math.max(0.2, (v.duration || 0) / 240);
        for (let t = 0; t <= v.duration && !cancelRef.current; t += step) {
          await seek(t);
          setTime(v.currentTime);
          await analyseCurrent();
          setProgress(t / v.duration);
        }
      } else {
        for (let i = 0; i < frameCount && !cancelRef.current; i++) {
          setIndex(i);
          await new Promise((r) => setTimeout(r, 0));
          await analyseCurrentAt(i);
          setProgress((i + 1) / frameCount);
        }
      }
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  // Analyse a specific still index (used by analyseAll so it does not depend on render timing).
  const analyseCurrentAt = async (i: number): Promise<void> => {
    if (!source || source.kind === 'video') return;
    const client = getVisionClient();
    let input: ImageBitmap | ImageData;
    if (source.kind === 'demo') {
      const f = source.frames[i]!;
      input = new ImageData(new Uint8ClampedArray(f.data), f.width, f.height);
    } else {
      const img = new Image();
      img.src = source.items[i]!.url;
      await img.decode();
      input = await grabFrame(img, preset.maxSide);
    }
    const res = await client.process(
      input,
      {
        frameId: i,
        timestamp: i * 1000,
        mediaTime: i,
        source: source.kind === 'demo' ? 'synthetic' : 'image',
      },
      {
        maxSide: preset.maxSide,
        rectifiedScale: preset.rectifiedScale,
        calibration: null,
        retrospective: true,
        wait: true,
      },
    );
    if (!res) return;
    const af: AnalyzedFrame = { key: `i${i}`, t: i, result: res.result };
    setFrames((m) => new Map(m).set(af.key, af));
    setCurrent(af);
  };

  const ordered = useMemo(() => [...frames.values()].sort((a, b) => a.t - b.t), [frames]);
  const hand: CompletedHand | null = useMemo(() => {
    if (ordered.length === 0) return null;
    return reconstructHand(
      ordered.map((f) => frameObservationFrom(f.result)),
      { source: source?.kind === 'demo' ? 'demo' : 'recording' },
    );
  }, [ordered, source?.kind]);

  // Retrospective equity per observed street vs one random hand (explicit assumption).
  const retro = useMemo(() => {
    if (!hand || hand.variant === 'plo4') return null;
    const hero = hand.players.find((p) => p.isHero);
    const heroCards =
      hero?.holeCards
        .filter((h) => h.card && h.status === 'identified')
        .map((h) => cardToInt(h.card!)) ?? [];
    if (heroCards.length !== 2) return null;
    const board = hand.board.map((b) => cardToInt(b.card!));
    const points = [0, 3, 4, 5]
      .filter((n) => n <= board.length)
      .map((n, i) => {
        const r = calculateEquity({
          players: [
            { label: 'Hero', kind: 'hand', cards: heroCards },
            { label: 'Random', kind: 'random' },
          ],
          board: board.slice(0, n),
          trials: 8000,
          seed: 11 + i,
        });
        return {
          x: i,
          y: r.players[0]!.equity,
          se: r.players[0]!.standardError,
          street: ['Preflop', 'Flop', 'Turn', 'River'][i]!,
          method: r.method,
        };
      });
    return points;
  }, [hand]);

  const correct = (card: Card): void => {
    if (!current || !correcting) return;
    const next = { ...current, result: applyCorrection(current.result, correcting, card) };
    setFrames((m) => new Map(m).set(next.key, next));
    setCurrent(next);
  };

  const save = async (): Promise<void> => {
    if (!hand) return;
    const id = createId('session');
    const obs = ordered.map((f) => frameObservationFrom(f.result));
    const confs = obs.map((o) => o.meanConfidence).filter((x): x is number => x !== null);
    await saveSession({
      id,
      kind: source?.kind === 'demo' ? 'demo' : 'recording',
      createdAt: new Date().toISOString(),
      title: source?.name ?? 'Recording',
      variant: hand.variant,
      status: hand.completeness,
      meanConfidence: confs.length ? confs.reduce((a, b) => a + b, 0) / confs.length : null,
      recognizedCards: [...hand.board, ...hand.players.flatMap((p) => p.holeCards)]
        .filter((c) => c.card)
        .map((c) => formatCard(c.card!)),
      missing: hand.missing,
      observations: obs.length,
      hand,
      frames: obs,
    });
    setSavedId(id);
  };

  const exportJson = (): void => {
    downloadText(
      `rivervanta-recognition-${Date.now()}.json`,
      JSON.stringify(
        {
          format: 'rivervanta.recognition',
          version: 1,
          source: { name: source?.name, kind: source?.kind, synthetic: source?.kind === 'demo' },
          classifier: stats.classifier,
          exportedAt: new Date().toISOString(),
          frames: ordered.map((f) => f.result),
          reconstruction: hand,
        },
        null,
        2,
      ),
    );
  };

  const runOcr = async (): Promise<void> => {
    if (!source) return;
    setOcrBusy(true);
    try {
      const el: HTMLCanvasElement | HTMLImageElement | HTMLVideoElement =
        source.kind === 'demo'
          ? canvasRef.current!
          : source.kind === 'video'
            ? videoRef.current!
            : imgRef.current!;
      const c = document.createElement('canvas');
      const w =
        el instanceof HTMLVideoElement
          ? el.videoWidth
          : el instanceof HTMLImageElement
            ? el.naturalWidth
            : el.width;
      const h =
        el instanceof HTMLVideoElement
          ? el.videoHeight
          : el instanceof HTMLImageElement
            ? el.naturalHeight
            : el.height;
      c.width = w;
      c.height = h;
      c.getContext('2d')!.drawImage(el, 0, 0);
      const t0 = performance.now();
      const { createWorker } = await import('tesseract.js');
      const worker = await createWorker('eng');
      await worker.setParameters({ tessedit_char_whitelist: '0123456789.,$/' });
      const { data } = await worker.recognize(c);
      await worker.terminate();
      const elapsed = performance.now() - t0;
      stats.update({ ocrMs: elapsed });
      setOcr({
        text: data.text.trim().split(/\s+/).filter(Boolean).join('  '),
        confidence: data.confidence / 100,
        ms: elapsed,
      });
    } catch (e) {
      setError(`OCR failed: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setOcrBusy(false);
    }
  };

  const onDrop = (e: DragEvent): void => {
    e.preventDefault();
    setDragOver(false);
    if (e.dataTransfer.files.length) loadFiles(e.dataTransfer.files);
  };

  const result = current?.result ?? null;
  const mediaClass = 'absolute inset-0 h-full w-full object-contain';

  return (
    <div>
      <PageHeader
        title="Recording Analyzer"
        description="Import screenshots or screen recordings and inspect recognition frame by frame. Files are processed locally and never uploaded."
        actions={
          source ? (
            <>
              <Button
                variant="secondary"
                icon={<FileUp size={16} />}
                onClick={() => inputRef.current?.click()}
              >
                Open file
              </Button>
              <Button
                variant="secondary"
                icon={<Download size={16} />}
                disabled={ordered.length === 0}
                onClick={exportJson}
              >
                Export JSON
              </Button>
            </>
          ) : null
        }
      />
      <input
        ref={inputRef}
        type="file"
        accept="image/*,video/*"
        multiple
        className="sr-only"
        aria-label="Choose image or video files"
        data-testid="file-input"
        onChange={(e) => {
          if (e.target.files?.length) loadFiles(e.target.files);
          e.target.value = '';
        }}
      />

      {!source ? (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={onDrop}
            className={cn(
              'grid min-h-[300px] place-items-center rounded-2xl border border-dashed p-8 text-center transition-colors',
              dragOver ? 'border-accent bg-accent/5' : 'border-line-strong bg-bg-2/50',
            )}
          >
            <div>
              {busy ? (
                <Loader2 className="mx-auto animate-spin text-accent-2" size={28} />
              ) : (
                <FileUp className="mx-auto text-accent-2" size={28} />
              )}
              <div className="mt-3 text-[15px] font-medium text-text">
                {busy ? 'Rendering synthetic demo…' : 'Drop images or a video here'}
              </div>
              <p className="mt-1 text-[13px] text-muted">
                PNG, JPEG, WebP, MP4, WebM or MOV. Processing stays on this device.
              </p>
              <div className="mt-5 flex flex-wrap justify-center gap-2">
                <Button
                  variant="primary"
                  icon={<FileUp size={16} />}
                  onClick={() => inputRef.current?.click()}
                >
                  Choose files
                </Button>
                <Button
                  variant="secondary"
                  icon={<PlayCircle size={16} />}
                  onClick={loadDemo}
                  disabled={busy}
                >
                  Load synthetic demo
                </Button>
              </div>
              {error && (
                <p className="mt-4 text-[12.5px] text-error" role="alert">
                  {error}
                </p>
              )}
            </div>
          </div>
          <Panel className="p-4 text-[12.5px] leading-relaxed text-muted">
            <SectionLabel>What to expect</SectionLabel>
            <ul className="mt-2 list-disc space-y-1.5 pl-4">
              <li>
                RiverVanta Display captures (with corner markers) are rectified and mapped to table
                positions.
              </li>
              <li>
                Other footage is analysed without a layout: card-shaped regions are detected and
                classified, usually with low confidence, and no positions are inferred.
              </li>
              <li>
                Information hidden behind overlays or facecams is reported as missing — never
                reconstructed.
              </li>
              <li>
                The demo is a deterministic synthetic hand passed through a simulated camera;
                recognition runs on it for real.
              </li>
            </ul>
          </Panel>
        </div>
      ) : (
        <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_400px]">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2 text-[13px] text-muted">
                {source.kind === 'video' ? <Film size={15} /> : <ImageIcon size={15} />}
                <span className="truncate text-text">{source.name}</span>
                {source.kind === 'demo' && <Badge tone="accent">Synthetic demo data</Badge>}
              </div>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setSource(null);
                  reset();
                }}
              >
                Close
              </Button>
            </div>
            <div className="relative aspect-video w-full overflow-hidden rounded-2xl border border-line bg-black">
              {source.kind === 'video' && (
                <video
                  ref={videoRef}
                  src={source.url}
                  playsInline
                  muted
                  preload="auto"
                  className={mediaClass}
                  onLoadedMetadata={(e) => setDuration(e.currentTarget.duration)}
                  onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
                  onPlay={() => setPlaying(true)}
                  onPause={() => setPlaying(false)}
                  onError={() => setError('This video could not be decoded by the browser.')}
                />
              )}
              {source.kind === 'images' && (
                <img
                  ref={imgRef}
                  src={source.items[index]?.url}
                  alt={source.items[index]?.name ?? ''}
                  className={mediaClass}
                />
              )}
              {source.kind === 'demo' && (
                <canvas ref={canvasRef} className={mediaClass} aria-label="Synthetic demo frame" />
              )}
              {settings.showOverlays && (
                <DetectionOverlay result={result} showLabels={settings.showLabels} />
              )}
              {busy && progress !== null && (
                <div className="absolute inset-x-0 bottom-0 h-1 bg-line">
                  <div
                    className="h-full bg-accent transition-[width]"
                    style={{ width: `${progress * 100}%` }}
                  />
                </div>
              )}
            </div>

            <Panel className="space-y-3 px-3 py-3">
              {source.kind === 'video' ? (
                <>
                  <div className="flex items-center gap-1.5">
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label="Previous frame"
                      onClick={() => void seek(time - FRAME_STEP)}
                      disabled={busy}
                    >
                      <ChevronLeft size={16} />
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      aria-label={playing ? 'Pause' : 'Play'}
                      onClick={() =>
                        playing ? videoRef.current?.pause() : void videoRef.current?.play()
                      }
                      disabled={busy}
                    >
                      {playing ? <Pause size={16} /> : <Play size={16} />}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label="Next frame"
                      onClick={() => void seek(time + FRAME_STEP)}
                      disabled={busy}
                    >
                      <ChevronRight size={16} />
                    </Button>
                    <span className="ml-1 font-mono text-[12px] tabular-nums text-muted">
                      {timeOf(time)} / {timeOf(duration)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={duration || 0}
                    step={FRAME_STEP}
                    value={time}
                    disabled={busy}
                    aria-label="Timeline"
                    onChange={(e) => void seek(Number(e.target.value))}
                    className="w-full"
                  />
                </>
              ) : (
                <>
                  <div className="flex items-center gap-1.5">
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label="Previous frame"
                      disabled={index === 0 || busy}
                      onClick={() => setIndex((i) => i - 1)}
                    >
                      <ChevronLeft size={16} />
                    </Button>
                    <span className="font-mono text-[12px] tabular-nums text-muted">
                      Frame {index + 1} / {frameCount}
                    </span>
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label="Next frame"
                      disabled={index >= frameCount - 1 || busy}
                      onClick={() => setIndex((i) => i + 1)}
                    >
                      <ChevronRight size={16} />
                    </Button>
                  </div>
                  {frameCount > 1 && (
                    <input
                      type="range"
                      min={0}
                      max={frameCount - 1}
                      step={1}
                      value={index}
                      disabled={busy}
                      aria-label="Frame"
                      onChange={(e) => setIndex(Number(e.target.value))}
                      className="w-full"
                    />
                  )}
                </>
              )}
              {/* Observation timeline */}
              {ordered.length > 0 && (
                <div
                  className="flex h-5 items-stretch gap-px overflow-hidden rounded"
                  aria-label="Analysed frames timeline"
                >
                  {ordered.map((f) => (
                    <button
                      key={f.key}
                      type="button"
                      title={`${source.kind === 'video' ? timeOf(f.t) : `frame ${f.t + 1}`} · ${f.result.status}`}
                      onClick={() => (source.kind === 'video' ? void seek(f.t) : setIndex(f.t))}
                      className={cn(
                        'min-w-[3px] flex-1',
                        f.result.status === 'ok'
                          ? 'bg-success/70'
                          : f.result.status === 'low-confidence'
                            ? 'bg-warning/70'
                            : 'bg-line-strong',
                        current?.key === f.key && 'ring-1 ring-text',
                      )}
                    />
                  ))}
                </div>
              )}
              <div className="flex flex-wrap gap-2">
                {busy ? (
                  <Button
                    size="sm"
                    variant="danger"
                    icon={<Square size={14} />}
                    onClick={() => (cancelRef.current = true)}
                  >
                    Stop analysis
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    variant="primary"
                    icon={<ScanSearch size={15} />}
                    onClick={() => void analyseAll()}
                  >
                    Analyse {source.kind === 'video' ? 'recording' : 'all frames'}
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="secondary"
                  icon={<Type size={15} />}
                  onClick={() => void runOcr()}
                  disabled={ocrBusy || busy}
                >
                  {ocrBusy ? 'Reading text…' : 'OCR numbers (experimental)'}
                </Button>
              </div>
              {ocr && (
                <div className="rounded-lg border border-line bg-bg/40 px-3 py-2 text-[12px] text-muted">
                  <span className="text-faint">
                    Tesseract.js · {ms(ocr.ms)} · mean conf {pct(ocr.confidence, 0)}:
                  </span>{' '}
                  <span className="font-mono text-text">{ocr.text || '(no digits found)'}</span>
                </div>
              )}
              <p className="text-[11px] text-faint">
                OCR downloads Tesseract language data (~11 MB) from jsDelivr on first use; frames
                themselves are never uploaded.
              </p>
              {error && (
                <p className="text-[12.5px] text-error" role="alert">
                  {error}
                </p>
              )}
            </Panel>
          </div>

          <div className="space-y-4">
            <Panel>
              <PanelHeader
                title="Frame result"
                meta={result ? <StatusBadge status={result.status} /> : busy ? 'analysing…' : '—'}
              />
              <div className="space-y-4 px-4 py-4">
                {result?.table ? (
                  <TableSummary
                    table={result.table}
                    compact
                    inferred={result.sceneMode === 'retrospective'}
                  />
                ) : result ? (
                  <p className="text-[13px] text-muted">
                    {result.status === 'no-scene'
                      ? `No calibrated RiverVanta display. ${result.cards.length} card-shaped region${result.cards.length === 1 ? '' : 's'} analysed without table positions.`
                      : 'No table could be interpreted in this frame.'}
                  </p>
                ) : (
                  <p className="text-[13px] text-muted">Analysing…</p>
                )}
                {result && result.cards.length > 0 && (
                  <div>
                    <SectionLabel>Detections · tap to correct</SectionLabel>
                    <ul className="mt-2 max-h-64 space-y-1 overflow-y-auto pr-1">
                      {result.cards.map((c) => (
                        <li key={c.slot}>
                          <button
                            type="button"
                            onClick={() => setCorrecting(c.slot)}
                            className="flex w-full items-center gap-3 rounded-lg px-2 py-1.5 text-left hover:bg-surface/60"
                          >
                            <PlayingCard card={c.card} size="xs" />
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2 text-[12px] text-text">
                                <span className="font-mono">{c.slot}</span>
                                {c.provenance === 'user-corrected' && (
                                  <Badge tone="accent">corrected</Badge>
                                )}
                              </div>
                              <div className="truncate text-[11px] text-faint">
                                {c.alternatives
                                  ?.map((a) => `${cardLabel(a.card)} ${a.score.toFixed(2)}`)
                                  .join(' · ')}
                              </div>
                            </div>
                            <ConfidenceMeter
                              score={c.confidence.score}
                              level={c.confidence.level}
                              className="w-24"
                            />
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {result && <IssueList issues={result.issues} />}
                {result && (
                  <div className="grid grid-cols-3 gap-2 border-t border-line pt-3 font-mono text-[11px] text-muted">
                    <span>total {ms(result.timings.total)}</span>
                    <span>classify {ms(result.timings.classify)}</span>
                    <span>sharp {result.quality.sharpness}</span>
                  </div>
                )}
              </div>
            </Panel>

            <Panel>
              <PanelHeader
                title="Hand reconstruction"
                meta={
                  hand ? (
                    <Badge
                      tone={
                        hand.completeness === 'complete'
                          ? 'success'
                          : hand.completeness === 'partial'
                            ? 'warning'
                            : 'default'
                      }
                    >
                      {hand.completeness}
                    </Badge>
                  ) : (
                    '—'
                  )
                }
              />
              <div className="space-y-4 px-4 py-4">
                {hand ? (
                  <>
                    <div className="flex flex-wrap items-end gap-5">
                      <div>
                        <SectionLabel>Board</SectionLabel>
                        <div className="mt-2 flex gap-1">
                          {hand.board.length ? (
                            hand.board.map((b) => (
                              <PlayingCard key={b.slot} card={b.card} size="sm" />
                            ))
                          ) : (
                            <span className="text-[12px] text-faint">none observed</span>
                          )}
                        </div>
                      </div>
                      <div>
                        <SectionLabel>Hero</SectionLabel>
                        <div className="mt-2 flex gap-1">
                          {hand.players
                            .find((p) => p.isHero)
                            ?.holeCards.map((h) => (
                              <PlayingCard
                                key={h.slot}
                                card={h.card}
                                faceDown={h.status === 'face-down'}
                                size="sm"
                              />
                            )) ?? <span className="text-[12px] text-faint">unknown</span>}
                        </div>
                      </div>
                    </div>
                    <div className="text-[12px] text-muted">
                      Streets observed:{' '}
                      <span className="text-text">
                        {hand.streetsObserved.join(' → ') || 'none'}
                      </span>{' '}
                      · frames {ordered.length}
                    </div>
                    {hand.missing.length > 0 && (
                      <div>
                        <SectionLabel>Missing information</SectionLabel>
                        <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[12px] text-muted">
                          {hand.missing.map((m) => (
                            <li key={m}>{m}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {retro && retro.length > 1 && (
                      <div>
                        <SectionLabel>Retrospective equity vs one random hand</SectionLabel>
                        <LineChart
                          points={retro}
                          xLabel={retro.map((r) => r.street).join(' · ')}
                          yLabel="Equity"
                          marker={0.5}
                        />
                        <p className="text-[11px] text-faint">
                          Assumes a single opponent holding a uniformly random hand; illustrates how
                          the board changed hero's showdown equity. Not a judgement of the decisions
                          made.
                        </p>
                      </div>
                    )}
                    <div className="flex flex-wrap gap-2">
                      <Button
                        size="sm"
                        variant="primary"
                        icon={<Save size={15} />}
                        onClick={() => void save()}
                      >
                        Save to history
                      </Button>
                      {savedId && (
                        <Link
                          href={`/history?id=${encodeURIComponent(savedId)}`}
                          className="self-center text-[12.5px] text-success underline underline-offset-2"
                        >
                          Saved — open
                        </Link>
                      )}
                    </div>
                  </>
                ) : (
                  <p className="text-[13px] text-muted">Analyse frames to build a hand timeline.</p>
                )}
              </div>
            </Panel>
          </div>
        </div>
      )}
      <CardPicker
        open={correcting !== null}
        onOpenChange={(o) => !o && setCorrecting(null)}
        title={`Correct ${correcting ?? ''}`}
        used={
          new Set(
            result?.cards
              .filter((c) => c.card && c.slot !== correcting)
              .map((c) => cardToInt(c.card!)) ?? [],
          )
        }
        onPick={correct}
      />
    </div>
  );
}
