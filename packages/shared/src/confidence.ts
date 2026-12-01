import type { ConfidenceLevel, DetectionConfidence } from './types';

export interface ConfidenceThresholds {
  readonly high: number;
  readonly medium: number;
  readonly low: number;
}

export const DEFAULT_THRESHOLDS: ConfidenceThresholds = { high: 0.8, medium: 0.55, low: 0.3 };

export function confidenceLevel(
  score: number,
  thresholds: ConfidenceThresholds = DEFAULT_THRESHOLDS,
): ConfidenceLevel {
  if (!Number.isFinite(score)) return 'rejected';
  if (score >= thresholds.high) return 'high';
  if (score >= thresholds.medium) return 'medium';
  if (score >= thresholds.low) return 'low';
  return 'rejected';
}

export function makeConfidence(
  score: number,
  components?: Record<string, number>,
  thresholds?: ConfidenceThresholds,
): DetectionConfidence {
  const clamped = Number.isFinite(score) ? Math.min(1, Math.max(0, score)) : 0;
  const rounded = Math.round(clamped * 1000) / 1000;
  return components
    ? { score: rounded, level: confidenceLevel(rounded, thresholds), components }
    : { score: rounded, level: confidenceLevel(rounded, thresholds) };
}

export const NO_CONFIDENCE: DetectionConfidence = { score: 0, level: 'rejected' };
export const CERTAIN: DetectionConfidence = { score: 1, level: 'high' };

/** Combines independent stage confidences multiplicatively (conservative). */
export function combineConfidence(...scores: number[]): number {
  return scores.reduce((acc, s) => acc * Math.min(1, Math.max(0, s)), 1);
}
