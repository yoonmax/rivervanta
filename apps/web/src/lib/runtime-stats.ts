import { create } from 'zustand';
import type {
  ClassifierKind,
  FrameQuality,
  PipelineStage,
  RecognitionStatus,
} from '@rivervanta/shared';

/** Live measurements shared between the scanner and the diagnostics dashboard. Never synthesised. */
export interface RuntimeStats {
  cameraResolution: { width: number; height: number } | null;
  cameraLabel: string | null;
  frameRate: number | null;
  processedFps: number | null;
  latencyMs: number | null;
  stageMs: Partial<Record<PipelineStage | 'transfer', number>>;
  processed: number;
  dropped: number;
  lastStatus: RecognitionStatus | null;
  lastQuality: FrameQuality | null;
  meanConfidence: number | null;
  classifier: ClassifierKind;
  backend: string;
  modelVersion: string;
  ocrMs: number | null;
  update: (patch: Partial<Omit<RuntimeStats, 'update' | 'reset'>>) => void;
  reset: () => void;
}

const initial = {
  cameraResolution: null,
  cameraLabel: null,
  frameRate: null,
  processedFps: null,
  latencyMs: null,
  stageMs: {},
  processed: 0,
  dropped: 0,
  lastStatus: null,
  lastQuality: null,
  meanConfidence: null,
  classifier: 'template' as ClassifierKind,
  backend: 'JavaScript (Web Worker)',
  modelVersion: 'template-ncc-1',
  ocrMs: null,
};

export const useRuntimeStats = create<RuntimeStats>()((set) => ({
  ...initial,
  update: (patch) => set(patch),
  reset: () => set({ ...initial }),
}));
