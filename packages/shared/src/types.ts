import type { Card } from './cards';

/* ------------------------------------------------------------------ */
/* Game vocabulary                                                     */
/* ------------------------------------------------------------------ */

/**
 * `nlhe`  — No-Limit Texas Hold'em (fully supported).
 * `plo4`  — Four-card Pot-Limit Omaha (experimental evaluator + equity; no live analysis).
 * `plo5`  — Recognised as a label only; not analysed.
 * `unknown` — not determined from the available evidence.
 */
export type PokerVariant = 'nlhe' | 'plo4' | 'plo5' | 'unknown';

export const HOLE_CARD_COUNT: Record<Exclude<PokerVariant, 'unknown'>, number> = {
  nlhe: 2,
  plo4: 4,
  plo5: 5,
};

export type BettingStreet = 'preflop' | 'flop' | 'turn' | 'river' | 'showdown' | 'unknown';

export const BOARD_COUNT_BY_STREET: Record<
  Exclude<BettingStreet, 'unknown' | 'showdown'>,
  number
> = { preflop: 0, flop: 3, turn: 4, river: 5 };

/**
 * Where a piece of information came from. RiverVanta never silently mixes these:
 *  - `observed`       — read directly from pixels by the recognition pipeline;
 *  - `inferred`       — derived from other evidence (e.g. street from board count);
 *  - `simulator`      — ground truth emitted by the built-in controlled simulator;
 *  - `user-corrected` — manually corrected by the user during review;
 *  - `unknown`        — not available.
 */
export type Provenance = 'observed' | 'inferred' | 'simulator' | 'user-corrected' | 'unknown';

export type ConfidenceLevel = 'high' | 'medium' | 'low' | 'rejected';

export interface DetectionConfidence {
  /** Calibrated-ish score in [0, 1]. Not a probability unless stated by the producing stage. */
  readonly score: number;
  readonly level: ConfidenceLevel;
  /** Optional breakdown, e.g. `{ rankMargin: 0.4, suitMargin: 0.9, quality: 0.8 }`. */
  readonly components?: Readonly<Record<string, number>>;
}

/* ------------------------------------------------------------------ */
/* Geometry                                                            */
/* ------------------------------------------------------------------ */

export interface Point {
  readonly x: number;
  readonly y: number;
}

export interface BoundingBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** Corners ordered top-left, top-right, bottom-right, bottom-left. */
export type Quad = readonly [Point, Point, Point, Point];

export interface Size {
  readonly width: number;
  readonly height: number;
}

/* ------------------------------------------------------------------ */
/* Observations                                                        */
/* ------------------------------------------------------------------ */

/**
 * Semantic location of a card in a scene:
 *  `board:0..4`, `hero:0..n`, `seat:<seat>:<index>`, or `free:<n>` when the card
 *  could not be associated with a known layout slot.
 */
export type SlotId =
  `board:${number}` | `hero:${number}` | `seat:${number}:${number}` | `free:${number}`;

export type CardObservationStatus =
  'identified' | 'unidentified' | 'face-down' | 'occluded' | 'not-visible';

export interface CardAlternative {
  readonly card: Card;
  readonly score: number;
}

export interface CardObservation {
  readonly slot: SlotId;
  /** `null` means the identity is unknown — never a guess. */
  readonly card: Card | null;
  readonly status: CardObservationStatus;
  readonly confidence: DetectionConfidence;
  readonly provenance: Provenance;
  readonly box?: BoundingBox;
  readonly alternatives?: readonly CardAlternative[];
}

export interface NumericObservation {
  readonly value: number | null;
  readonly text: string | null;
  readonly confidence: DetectionConfidence;
  readonly provenance: Provenance;
  readonly box?: BoundingBox;
}

export type PlayerStatus = 'active' | 'folded' | 'all-in' | 'sitting-out' | 'empty' | 'unknown';

export interface PlayerObservation {
  readonly seat: number;
  readonly isHero: boolean;
  readonly status: PlayerStatus;
  readonly statusProvenance: Provenance;
  readonly stack: NumericObservation | null;
  readonly bet: NumericObservation | null;
  readonly holeCards: readonly CardObservation[];
  readonly isDealer: boolean | null;
}

export interface Observed<T> {
  readonly value: T;
  readonly provenance: Provenance;
  readonly confidence: DetectionConfidence;
}

export interface TableObservation {
  readonly variant: Observed<PokerVariant>;
  readonly street: Observed<BettingStreet>;
  readonly board: readonly CardObservation[];
  readonly pot: NumericObservation | null;
  readonly players: readonly PlayerObservation[];
  readonly heroSeat: number | null;
}

/* ------------------------------------------------------------------ */
/* Recognition pipeline outputs                                        */
/* ------------------------------------------------------------------ */

export type DetectionKind = 'card' | 'marker' | 'numeric' | 'screen' | 'code-strip';

export interface Detection {
  readonly id: string;
  readonly kind: DetectionKind;
  /** Box in source-frame pixel coordinates. */
  readonly box: BoundingBox;
  readonly quad?: Quad;
  readonly label: string | null;
  readonly confidence: DetectionConfidence;
}

export interface FrameQuality {
  /** Mean luma, 0..255. */
  readonly brightness: number;
  /** Luma standard deviation, 0..~128. */
  readonly contrast: number;
  /** Variance of the Laplacian; low values indicate blur. */
  readonly sharpness: number;
  /** Fraction of near-saturated pixels (specular glare proxy), 0..1. */
  readonly glareFraction: number;
  readonly flags: readonly ('dark' | 'bright' | 'low-contrast' | 'blurry' | 'glare')[];
}

export type ScreenStatus = 'detected' | 'manual' | 'not-found' | 'not-required';

export interface ScreenEstimate {
  readonly status: ScreenStatus;
  readonly quad: Quad | null;
  readonly confidence: DetectionConfidence;
  /** True only when the controlled-simulator signature strip decoded with a valid checksum. */
  readonly controlledScene: boolean;
  readonly sessionCode: number | null;
}

export type ValidationIssueCode =
  | 'duplicate-card'
  | 'invalid-board-count'
  | 'invalid-hole-count'
  | 'unsupported-variant'
  | 'inconsistent-observation'
  | 'missing-input'
  | 'stale-observation'
  | 'low-confidence'
  | 'board-regression'
  | 'invalid-card';

export interface ValidationIssue {
  readonly code: ValidationIssueCode;
  readonly severity: 'error' | 'warning' | 'info';
  readonly message: string;
  readonly slots?: readonly SlotId[];
}

export type RecognitionStatus = 'ok' | 'low-confidence' | 'no-scene' | 'unsupported' | 'error';

export type PipelineStage =
  | 'acquire'
  | 'preprocess'
  | 'screen'
  | 'rectify'
  | 'detect'
  | 'classify'
  | 'ocr'
  | 'validate'
  | 'interpret'
  | 'total';

export type ClassifierKind = 'template' | 'onnx' | 'hybrid';

export interface RecognitionResult {
  readonly frameId: number;
  /** Wall-clock ms (performance.now or Date.now) at acquisition. */
  readonly timestamp: number;
  /** Media time in seconds for recordings, if known. */
  readonly mediaTime: number | null;
  readonly source: 'camera' | 'image' | 'video' | 'synthetic';
  readonly inputSize: Size;
  readonly quality: FrameQuality;
  readonly screen: ScreenEstimate;
  readonly detections: readonly Detection[];
  readonly cards: readonly CardObservation[];
  readonly table: TableObservation | null;
  readonly status: RecognitionStatus;
  readonly issues: readonly ValidationIssue[];
  readonly timings: Partial<Record<PipelineStage, number>>;
  readonly classifier: ClassifierKind;
  /**
   * `controlled`: RiverVanta display found (layout known).
   * `retrospective`: third-party design read without a known layout (positions inferred).
   * `none`: no table interpretation.
   */
  readonly sceneMode: 'controlled' | 'retrospective' | 'none';
}

/** A recognition result placed on an observation timeline. */
export interface FrameObservation {
  readonly frameId: number;
  readonly timestamp: number;
  readonly mediaTime: number | null;
  readonly status: RecognitionStatus;
  readonly table: TableObservation | null;
  readonly issues: readonly ValidationIssue[];
  readonly meanConfidence: number | null;
}

/* ------------------------------------------------------------------ */
/* Hands, simulation, analysis                                         */
/* ------------------------------------------------------------------ */

export type ActionType =
  'post-small-blind' | 'post-big-blind' | 'fold' | 'check' | 'call' | 'bet' | 'raise';

export interface HandAction {
  readonly seat: number;
  readonly street: Exclude<BettingStreet, 'showdown' | 'unknown'>;
  readonly type: ActionType;
  /** Chips added to the pot by this action. */
  readonly amount: number;
  /** Total street contribution after this action (for bets/raises: the "to" amount). */
  readonly toAmount: number;
  readonly allIn: boolean;
  readonly provenance: Provenance;
}

export type HandCompleteness = 'complete' | 'partial' | 'insufficient';

export interface CompletedHandPlayer {
  readonly seat: number;
  readonly isHero: boolean;
  readonly holeCards: readonly CardObservation[];
  readonly startingStack: number | null;
  readonly finalStack: number | null;
  readonly won: number | null;
  readonly finalStatus: PlayerStatus;
}

export interface TimelineEvent {
  readonly t: number;
  readonly mediaTime: number | null;
  readonly kind: 'street' | 'card' | 'action' | 'issue' | 'note' | 'pot';
  readonly label: string;
  readonly provenance: Provenance;
}

export interface CompletedHand {
  readonly id: string;
  readonly createdAt: string;
  readonly source: 'simulation' | 'recording' | 'camera' | 'demo';
  readonly variant: PokerVariant;
  readonly stakes: { readonly smallBlind: number; readonly bigBlind: number } | null;
  readonly board: readonly CardObservation[];
  readonly players: readonly CompletedHandPlayer[];
  readonly heroSeat: number | null;
  readonly actions: readonly HandAction[];
  readonly streetsObserved: readonly BettingStreet[];
  readonly finalPot: number | null;
  readonly completeness: HandCompleteness;
  /** Human-readable list of information that is missing for a full reconstruction. */
  readonly missing: readonly string[];
  readonly timeline: readonly TimelineEvent[];
  readonly issues: readonly ValidationIssue[];
}

export interface SimulationPlayer {
  readonly seat: number;
  readonly label: string;
  readonly isHero: boolean;
  readonly stack: number;
  readonly committed: number;
  readonly streetCommitted: number;
  readonly holeCards: readonly Card[];
  readonly status: PlayerStatus;
  readonly hasActed: boolean;
}

export interface SimulationState {
  readonly id: string;
  readonly variant: 'nlhe';
  readonly seed: number;
  readonly handNumber: number;
  readonly street: BettingStreet;
  readonly dealerSeat: number;
  readonly smallBlind: number;
  readonly bigBlind: number;
  readonly players: readonly SimulationPlayer[];
  readonly board: readonly Card[];
  readonly pot: number;
  readonly currentBet: number;
  readonly lastRaiseSize: number;
  readonly toAct: number | null;
  readonly actions: readonly HandAction[];
  readonly winners: readonly { seat: number; amount: number; handLabel: string | null }[];
  readonly isComplete: boolean;
}

export type AnalysisMethod = 'exact' | 'monte-carlo';

export interface EquityPlayerResult {
  readonly label: string;
  readonly win: number;
  readonly tie: number;
  readonly lose: number;
  /** Expected share of the pot (win + fractional tie share). */
  readonly equity: number;
  readonly standardError: number;
}

export interface AnalysisResult {
  readonly kind: 'equity';
  readonly variant: 'nlhe' | 'plo4';
  readonly method: AnalysisMethod;
  readonly trials: number;
  readonly seed: number | null;
  readonly players: readonly EquityPlayerResult[];
  readonly durationMs: number;
  readonly assumptions: readonly string[];
}

export interface BenchmarkMetric {
  readonly name: string;
  readonly value: number;
  readonly unit: string;
  readonly n: number;
  readonly detail?: string;
}

export interface BenchmarkResult {
  readonly id: string;
  readonly suite: string;
  readonly createdAt: string;
  readonly environment: {
    readonly userAgent: string;
    readonly hardwareConcurrency: number | null;
    readonly backend: string;
    readonly classifier: ClassifierKind;
  };
  readonly fixtureSet: string;
  readonly metrics: readonly BenchmarkMetric[];
  readonly notes: readonly string[];
}
