import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Point } from '@rivervanta/shared';

export type PerformancePreset = 'battery' | 'balanced' | 'quality';

export const PRESETS: Record<
  PerformancePreset,
  { label: string; targetFps: number; maxSide: number; rectifiedScale: number; description: string }
> = {
  battery: {
    label: 'Battery saver',
    targetFps: 3,
    maxSide: 960,
    rectifiedScale: 0.5,
    description: '3 analyses/s, 960 px frames',
  },
  balanced: {
    label: 'Balanced',
    targetFps: 6,
    maxSide: 1280,
    rectifiedScale: 0.75,
    description: '6 analyses/s, 1280 px frames',
  },
  quality: {
    label: 'Quality',
    targetFps: 10,
    maxSide: 1600,
    rectifiedScale: 0.9,
    description: 'Up to 10 analyses/s, 1600 px frames',
  },
};

export interface Settings {
  facingMode: 'environment' | 'user';
  deviceId: string | null;
  resolution: '720p' | '1080p';
  preset: PerformancePreset;
  showOverlays: boolean;
  showLabels: boolean;
  classifier: 'template' | 'onnx';
  /** Read third-party card designs (retrospective, positions inferred) when no RiverVanta display is found. */
  retrospectiveReader: boolean;
  reduceMotion: 'system' | 'always';
  /** Manual calibration quad in normalised [0,1] frame coordinates (TL, TR, BR, BL). */
  calibration: [Point, Point, Point, Point] | null;
  dismissedIntro: boolean;
}

interface SettingsStore extends Settings {
  set: (patch: Partial<Settings>) => void;
  reset: () => void;
}

export const DEFAULT_SETTINGS: Settings = {
  facingMode: 'environment',
  deviceId: null,
  resolution: '720p',
  preset: 'balanced',
  showOverlays: true,
  showLabels: true,
  classifier: 'template',
  retrospectiveReader: true,
  reduceMotion: 'system',
  calibration: null,
  dismissedIntro: false,
};

export const useSettings = create<SettingsStore>()(
  persist(
    (set) => ({
      ...DEFAULT_SETTINGS,
      set: (patch) => set(patch),
      reset: () => set({ ...DEFAULT_SETTINGS }),
    }),
    {
      name: 'rivervanta.settings',
      version: 2,
      migrate: (state) => ({ ...DEFAULT_SETTINGS, ...(state as Partial<Settings>) }),
    },
  ),
);
