import {
  CARD_RANKS,
  CARD_SUITS,
  NO_CONFIDENCE,
  makeConfidence,
  type BoundingBox,
  type Card,
  type CardAlternative,
  type CardObservation,
  type Detection,
  type PipelineStage,
  type PlayerObservation,
  type Point,
  type Quad,
  type RecognitionResult,
  type RecognitionStatus,
  type ScreenEstimate,
  type SlotId,
  type TableObservation,
  type ValidationIssue,
} from '@rivervanta/shared';
import { demoteConflicts, streetFromBoardCount, validateTable } from '@rivervanta/game-state';
import { applyHomography, computeHomography, warpPerspective, type Mat3 } from '../image/ops';
import type { RgbaImage } from '../image/types';
import {
  BOARD_SLOTS,
  MARKER_CENTERS,
  POT_REGION,
  SCENE_HEIGHT,
  SCENE_WIDTH,
  SEAT_LAYOUTS,
} from '../spec';
import { TemplateCardClassifier, type CardClassification, type CardClassifier } from './classify';
import { assessQuality, detectCardCandidates, detectMarkers, type CardCandidate } from './detect';
import { cardBackEvidence, readDigits, readSeatStatus, readSessionCode } from './scene-read';
import { readFaceCards, type FaceCard } from './faces';
import { inferLayout } from './layout';
import type { TinyCnn } from '../nn/tiny-cnn';

/**
 * Stage orchestration:
 *   1 acquire (caller) → 2 preprocess/quality → 3 screen + rectify → 4 detect →
 *   5 classify/OCR → 6 validate → 7 interpret. Temporal consistency (stage 8)
 *   lives in @rivervanta/game-state and runs across frames.
 */

export interface PipelineOptions {
  readonly classifier?: CardClassifier;
  /** Rectified canonical scene scale (1 = 1600 × 900). */
  readonly rectifiedScale?: number;
  /** Manual calibration quad in input-frame pixels (used when markers are not found). */
  readonly manualQuad?: Quad | null;
  /** Identity confidence below which a card is reported as unidentified. */
  readonly minCardConfidence?: number;
  /** Skip marker detection and treat the frame as an unrectified image. */
  readonly disableScreenDetection?: boolean;
  /**
   * Glyph classifier for the retrospective third-party reader. When provided and no
   * controlled display is found, coloured-face and other third-party card designs are read
   * and table roles inferred (never used to enable live analysis).
   */
  readonly retrospective?: TinyCnn | null;
}

export interface FrameMeta {
  readonly frameId: number;
  readonly timestamp: number;
  readonly mediaTime?: number | null;
  readonly source: RecognitionResult['source'];
}

export interface RecognitionDebug {
  readonly rectified: RgbaImage | null;
  readonly homography: Mat3 | null;
}

const now = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());

const defaultClassifier = new TemplateCardClassifier();

function scaleBox(b: BoundingBox, s: number): BoundingBox {
  return { x: b.x * s, y: b.y * s, width: b.width * s, height: b.height * s };
}

function iou(a: BoundingBox, b: BoundingBox): number {
  const x0 = Math.max(a.x, b.x);
  const y0 = Math.max(a.y, b.y);
  const x1 = Math.min(a.x + a.width, b.x + b.width);
  const y1 = Math.min(a.y + a.height, b.y + b.height);
  const inter = Math.max(0, x1 - x0) * Math.max(0, y1 - y0);
  return inter / (a.width * a.height + b.width * b.height - inter);
}

function boxToFrame(box: BoundingBox, H: Mat3, s: number): { quad: Quad; box: BoundingBox } {
  const pts: Point[] = [
    { x: box.x / s, y: box.y / s },
    { x: (box.x + box.width) / s, y: box.y / s },
    { x: (box.x + box.width) / s, y: (box.y + box.height) / s },
    { x: box.x / s, y: (box.y + box.height) / s },
  ].map((p) => applyHomography(H, p));
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  return {
    quad: [pts[0]!, pts[1]!, pts[2]!, pts[3]!],
    box: {
      x: Math.min(...xs),
      y: Math.min(...ys),
      width: Math.max(...xs) - Math.min(...xs),
      height: Math.max(...ys) - Math.min(...ys),
    },
  };
}

function alternativesOf(c: CardClassification): CardAlternative[] {
  const combos: CardAlternative[] = [];
  CARD_RANKS.forEach((rank, ri) =>
    CARD_SUITS.forEach((suit, si) => {
      combos.push({
        card: { rank, suit },
        score: Math.max(0, c.rankScores[ri]!) * Math.max(0, c.suitScores[si]!),
      });
    }),
  );
  return combos
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .map((a) => ({ ...a, score: Math.round(a.score * 1000) / 1000 }));
}

function toObservation(
  slot: SlotId,
  cls: CardClassification,
  cand: CardCandidate,
  frameBox: BoundingBox,
  qualityFactor: number,
  minConfidence: number,
): CardObservation {
  const score = cls.confidence * (0.85 + 0.15 * cand.shapeScore) * qualityFactor;
  const confidence = makeConfidence(score, {
    rank: Math.round(cls.rankConfidence * 1000) / 1000,
    suit: Math.round(cls.suitConfidence * 1000) / 1000,
    shape: Math.round(cand.shapeScore * 1000) / 1000,
    quality: Math.round(qualityFactor * 1000) / 1000,
  });
  const card: Card = { rank: cls.rank, suit: cls.suit };
  const identified = score >= minConfidence;
  return {
    slot,
    card: identified ? card : null,
    status: identified ? 'identified' : 'unidentified',
    confidence,
    provenance: 'observed',
    box: frameBox,
    alternatives: alternativesOf(cls),
  };
}

function emptySlot(
  slot: SlotId,
  status: CardObservation['status'] = 'not-visible',
  score = 0.9,
): CardObservation {
  return { slot, card: null, status, confidence: makeConfidence(score), provenance: 'observed' };
}

/** Runs stages 2–7 on one frame. Pure with respect to its inputs; safe in a Worker. */
export async function recognizeFrame(
  img: RgbaImage,
  meta: FrameMeta,
  options: PipelineOptions = {},
): Promise<RecognitionResult & { debug: RecognitionDebug }> {
  const timings: Partial<Record<PipelineStage, number>> = {};
  const t0 = now();
  let t = t0;
  const mark = (stage: PipelineStage): void => {
    const n = now();
    timings[stage] = Math.round((n - t) * 100) / 100;
    t = n;
  };
  const classifier = options.classifier ?? defaultClassifier;
  const minConf = options.minCardConfidence ?? 0.45;
  const s = options.rectifiedScale ?? 0.75;
  const detections: Detection[] = [];
  const issues: ValidationIssue[] = [];

  if (img.width < 64 || img.height < 64) {
    return {
      frameId: meta.frameId,
      timestamp: meta.timestamp,
      mediaTime: meta.mediaTime ?? null,
      source: meta.source,
      inputSize: { width: img.width, height: img.height },
      quality: { brightness: 0, contrast: 0, sharpness: 0, glareFraction: 0, flags: [] },
      screen: {
        status: 'not-found',
        quad: null,
        confidence: NO_CONFIDENCE,
        controlledScene: false,
        sessionCode: null,
      },
      detections: [],
      cards: [],
      table: null,
      status: 'unsupported',
      issues: [
        {
          code: 'missing-input',
          severity: 'error',
          message: 'Frame is too small to analyse (minimum 64 × 64).',
        },
      ],
      timings: { total: 0 },
      classifier: classifier.kind,
      sceneMode: 'none',
      debug: { rectified: null, homography: null },
    };
  }

  // Stage 2 — quality.
  const quality = assessQuality(img);
  const qualityFactor =
    1 -
    (quality.flags.includes('blurry') ? 0.15 : 0) -
    (quality.flags.includes('glare') ? 0.1 : 0) -
    (quality.flags.includes('dark') || quality.flags.includes('bright') ? 0.1 : 0) -
    (quality.flags.includes('low-contrast') ? 0.1 : 0);
  mark('preprocess');

  // Stage 3 — screen detection.
  let quad: Quad | null = null;
  let screen: ScreenEstimate = {
    status: 'not-found',
    quad: null,
    confidence: NO_CONFIDENCE,
    controlledScene: false,
    sessionCode: null,
  };
  if (!options.disableScreenDetection) {
    const markers = detectMarkers(img);
    for (const c of markers.candidates) {
      const scaleBack =
        Math.max(img.width, img.height) > 640 ? Math.max(img.width, img.height) / 640 : 1;
      detections.push({
        id: `marker-${c.id}`,
        kind: 'marker',
        box: scaleBox(c.box, scaleBack),
        label: 'fiducial',
        confidence: makeConfidence(markers.quad ? 0.9 : 0.4),
      });
    }
    if (markers.quad) {
      quad = markers.quad;
      if (markers.estimatedCorners) {
        issues.push({
          code: 'inconsistent-observation',
          severity: 'info',
          message: 'One display marker is hidden; its corner was estimated from the other three.',
        });
      }
      screen = {
        status: 'detected',
        quad,
        confidence: makeConfidence(markers.confidence),
        controlledScene: false,
        sessionCode: null,
      };
    } else if (options.manualQuad) {
      quad = options.manualQuad;
      screen = {
        status: 'manual',
        quad,
        confidence: makeConfidence(0.6),
        controlledScene: false,
        sessionCode: null,
      };
    }
  } else {
    screen = { ...screen, status: 'not-required' };
  }
  mark('screen');

  let rect: RgbaImage | null = null;
  let H: Mat3 | null = null;
  if (quad) {
    H = computeHomography(MARKER_CENTERS, quad);
    if (H) {
      const S: Mat3 = [1 / s, 0, 0, 0, 1 / s, 0, 0, 0, 1];
      const M = multiply(H, S);
      rect = warpPerspective(
        img,
        M,
        Math.round(SCENE_WIDTH * s),
        Math.round(SCENE_HEIGHT * s),
        [9, 12, 18],
      );
    }
  }
  mark('rectify');

  let sessionCode: number | null = null;
  if (rect) {
    const code = readSessionCode(rect, s);
    sessionCode = code.code;
    screen = { ...screen, controlledScene: code.code !== null, sessionCode: code.code };
    if (code.code === null) {
      issues.push({
        code: 'inconsistent-observation',
        severity: 'info',
        message:
          'Display signature not decoded: scene is not verified as the controlled simulator.',
      });
    }
  }

  // Stage 4 — detection.
  const detectImg = rect ?? img;
  const candidates = detectCardCandidates(detectImg);
  const cardCands = candidates.filter((c) => c.kind === 'card');
  for (const m of candidates.filter((c) => c.kind === 'merged')) {
    const fb = rect && H ? boxToFrame(m.box, H, s) : { box: m.box, quad: undefined };
    detections.push({
      id: `merged-${m.box.x}-${m.box.y}`,
      kind: 'card',
      box: fb.box,
      ...(fb.quad ? { quad: fb.quad } : {}),
      label: 'unresolved region',
      confidence: makeConfidence(0.2),
    });
  }
  mark('detect');

  // Stage 5 — classification.
  const classes = await classifier.classify(
    detectImg,
    cardCands.map((c) => c.box),
  );
  mark('classify');

  // Slot association.
  const slotBoxes: { slot: SlotId; box: BoundingBox }[] = [];
  if (rect) {
    BOARD_SLOTS.forEach((b, i) => slotBoxes.push({ slot: `board:${i}`, box: scaleBox(b, s) }));
    for (const seat of SEAT_LAYOUTS) {
      seat.cards.forEach((b, i) =>
        slotBoxes.push({
          slot: seat.seat === 0 ? `hero:${i}` : `seat:${seat.seat}:${i}`,
          box: scaleBox(b, s),
        }),
      );
    }
  }
  const observations: CardObservation[] = [];
  let free = 0;
  cardCands.forEach((cand, i) => {
    let slot: SlotId = `free:${free}`;
    let bestIou = 0.3;
    for (const sb of slotBoxes) {
      const o = iou(cand.box, sb.box);
      if (o > bestIou) {
        bestIou = o;
        slot = sb.slot;
      }
    }
    if (slot.startsWith('free')) free++;
    const fb = rect && H ? boxToFrame(cand.box, H, s) : { box: cand.box, quad: undefined };
    const obs = toObservation(slot, classes[i]!, cand, fb.box, qualityFactor, minConf);
    observations.push(obs);
    detections.push({
      id: `card-${i}`,
      kind: 'card',
      box: fb.box,
      ...(fb.quad ? { quad: fb.quad } : {}),
      label: obs.card ? `${obs.card.rank}${obs.card.suit}` : '?',
      confidence: obs.confidence,
    });
  });

  // OCR + seat reading on the rectified scene.
  let table: TableObservation | null = null;
  if (rect && H) {
    const potFrame = boxToFrame(scaleBox(POT_REGION, s), H, s);
    const pot = readDigits(img, H, POT_REGION, potFrame.box);
    if (pot.value !== null) {
      const fb = potFrame;
      detections.push({
        id: 'pot',
        kind: 'numeric',
        box: fb.box,
        quad: fb.quad,
        label: `pot ${pot.text}`,
        confidence: pot.confidence,
      });
    }
    mark('ocr');

    const bySlot = new Map(observations.map((o) => [o.slot, o]));
    const board = BOARD_SLOTS.map((_, i) => bySlot.get(`board:${i}`) ?? emptySlot(`board:${i}`));
    const players: PlayerObservation[] = SEAT_LAYOUTS.map((layout) => {
      const st = readSeatStatus(rect!, layout.statusStrip, layout.plate, s);
      const stack =
        st.status === 'empty'
          ? null
          : readDigits(
              img,
              H!,
              layout.stackRegion,
              boxToFrame(scaleBox(layout.stackRegion, s), H!, s).box,
            );
      const holeCards = layout.cards.map((box, i) => {
        const slot: SlotId = layout.seat === 0 ? `hero:${i}` : `seat:${layout.seat}:${i}`;
        const seen = bySlot.get(slot);
        if (seen) return seen;
        const back = cardBackEvidence(rect!, box, s);
        return back > 0.035
          ? emptySlot(slot, 'face-down', Math.min(1, back * 12))
          : emptySlot(slot, 'not-visible', 0.8);
      });
      return {
        seat: layout.seat,
        isHero: layout.seat === 0,
        status: st.status,
        statusProvenance: 'observed',
        stack:
          stack && stack.value !== null
            ? {
                value: stack.value,
                text: stack.text,
                confidence: stack.confidence,
                provenance: 'observed',
              }
            : null,
        bet: null,
        holeCards,
        isDealer: null,
      };
    });
    const visibleBoard = board.filter((b) => b.status !== 'not-visible').length;
    const street = streetFromBoardCount(visibleBoard);
    table = {
      variant: screen.controlledScene
        ? { value: 'nlhe', provenance: 'inferred', confidence: makeConfidence(0.95) }
        : { value: 'unknown', provenance: 'unknown', confidence: NO_CONFIDENCE },
      street: {
        value: street,
        provenance: street === 'unknown' ? 'unknown' : 'inferred',
        confidence: makeConfidence(street === 'unknown' ? 0 : 0.9),
      },
      board,
      pot:
        pot.value !== null
          ? { value: pot.value, text: pot.text, confidence: pot.confidence, provenance: 'observed' }
          : null,
      players,
      heroSeat: 0,
    };
  } else {
    mark('ocr');
  }

  // Retrospective reader for third-party designs (no controlled display).
  let sceneMode: RecognitionResult['sceneMode'] = rect ? 'controlled' : 'none';
  if (!rect && options.retrospective) {
    const read = readFaceCards(img, options.retrospective);
    if (read.cards.length > 0) {
      sceneMode = 'retrospective';
      const layout = inferLayout(read.cards, img);
      const toObs = (fc: FaceCard, slot: SlotId): CardObservation => ({
        slot,
        card: fc.card,
        status: 'identified',
        confidence: makeConfidence(fc.confidence * qualityFactor, {
          rank: Math.round(fc.components.rank * 1000) / 1000,
          suit: Math.round(fc.components.suit * 1000) / 1000,
          geometry: fc.components.geometry,
        }),
        provenance: 'observed',
        box: fc.box,
      });
      // A null slot inside the inferred row means a card is there but could not be read.
      const boardObs = layout.board.map((c, i) =>
        c ? toObs(c, `board:${i}`) : emptySlot(`board:${i}`, 'unidentified', 0),
      );
      const heroObs = layout.hero.map((c, i) => toObs(c, `hero:${i}`));
      const otherObs = layout.others.map((c, i) => toObs(c, `free:${free + i}`));
      // Replace the white-face template guesses with the retrospective reading.
      observations.length = 0;
      detections.splice(0, detections.length, ...detections.filter((d) => d.kind !== 'card'));
      observations.push(
        ...boardObs.filter((o) => o.status === 'identified'),
        ...heroObs,
        ...otherObs,
      );
      for (const o of observations) {
        detections.push({
          id: `rcard-${o.slot}`,
          kind: 'card',
          box: o.box!,
          label: o.card ? `${o.card.rank}${o.card.suit}` : '?',
          confidence: o.confidence,
        });
      }
      const board = [0, 1, 2, 3, 4].map(
        (i) => boardObs[i] ?? emptySlot(`board:${i}`, 'not-visible', 0.5),
      );
      const street = streetFromBoardCount(boardObs.length);
      table = {
        variant: { value: 'unknown', provenance: 'unknown', confidence: NO_CONFIDENCE },
        street: {
          value: street,
          provenance: street === 'unknown' ? 'unknown' : 'inferred',
          confidence: makeConfidence(street === 'unknown' ? 0 : 0.6),
        },
        board,
        pot: null,
        players: [
          {
            seat: 0,
            isHero: true,
            status: heroObs.length ? 'active' : 'unknown',
            statusProvenance: heroObs.length ? 'inferred' : 'unknown',
            stack: null,
            bet: null,
            holeCards: heroObs.length
              ? heroObs
              : [emptySlot('hero:0', 'not-visible', 0.3), emptySlot('hero:1', 'not-visible', 0.3)],
            isDealer: null,
          },
        ],
        heroSeat: 0,
      };
      issues.push({
        code: 'inconsistent-observation',
        severity: 'info',
        message:
          'Third-party layout: board and hero positions are inferred from card arrangement. Live analysis is disabled.',
      });
    }
    mark('classify');
  }

  // Stage 6 — validation.
  let cards = observations;
  if (table) {
    const tableIssues = validateTable(table);
    issues.push(...tableIssues);
    if (tableIssues.some((i) => i.code === 'duplicate-card')) {
      const fixed = new Map(
        demoteConflicts(
          [...table.board, ...table.players.flatMap((p) => p.holeCards)],
          tableIssues,
        ).map((c) => [c.slot, c]),
      );
      table = {
        ...table,
        board: table.board.map((b) => fixed.get(b.slot) ?? b),
        players: table.players.map((p) => ({
          ...p,
          holeCards: p.holeCards.map((h) => fixed.get(h.slot) ?? h),
        })),
      };
      cards = observations.map((o) => fixed.get(o.slot) ?? o);
    }
  } else if (observations.length > 0 && sceneMode === 'none') {
    issues.push({
      code: 'missing-input',
      severity: 'info',
      message: 'No calibrated display found: cards are reported without table positions.',
    });
  }
  mark('validate');

  // Stage 7 — overall status.
  const identified = cards.filter((c) => c.status === 'identified');
  const meanConf = identified.length
    ? identified.reduce((a, c) => a + c.confidence.score, 0) / identified.length
    : 0;
  let status: RecognitionStatus;
  if (!quad && sceneMode !== 'retrospective') status = 'no-scene';
  else if (sceneMode === 'retrospective') status = 'low-confidence';
  else if (
    issues.some((i) => i.severity === 'error') ||
    cards.some((c) => c.status === 'unidentified') ||
    (identified.length > 0 && meanConf < 0.6) ||
    !screen.controlledScene
  ) {
    status = 'low-confidence';
  } else status = 'ok';
  if (quality.flags.length > 0 && status === 'ok' && meanConf < 0.75) status = 'low-confidence';
  mark('interpret');
  timings.total = Math.round((now() - t0) * 100) / 100;

  return {
    frameId: meta.frameId,
    timestamp: meta.timestamp,
    mediaTime: meta.mediaTime ?? null,
    source: meta.source,
    inputSize: { width: img.width, height: img.height },
    quality,
    screen: { ...screen, sessionCode },
    detections,
    cards,
    table,
    status,
    issues,
    timings,
    classifier: classifier.kind,
    sceneMode,
    debug: { rectified: rect, homography: H },
  };
}

function multiply(a: Mat3, b: Mat3): Mat3 {
  const r = new Array<number>(9).fill(0);
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < 3; j++)
      for (let k = 0; k < 3; k++) r[i * 3 + j]! += a[i * 3 + k]! * b[k * 3 + j]!;
  return r as Mat3;
}
