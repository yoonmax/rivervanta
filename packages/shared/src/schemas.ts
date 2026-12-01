import { z } from 'zod';
import { CARD_RANKS, CARD_SUITS } from './cards';

/** Runtime validation for data crossing trust boundaries (imports, IndexedDB, workers). */

export const CardSchema = z.object({
  rank: z.enum(CARD_RANKS),
  suit: z.enum(CARD_SUITS),
});

export const ProvenanceSchema = z.enum([
  'observed',
  'inferred',
  'simulator',
  'user-corrected',
  'unknown',
]);

export const ConfidenceSchema = z.object({
  score: z.number().min(0).max(1),
  level: z.enum(['high', 'medium', 'low', 'rejected']),
  components: z.record(z.string(), z.number()).optional(),
});

export const BoxSchema = z.object({
  x: z.number(),
  y: z.number(),
  width: z.number().nonnegative(),
  height: z.number().nonnegative(),
});

export const SlotIdSchema = z
  .string()
  .regex(/^(board:\d+|hero:\d+|seat:\d+:\d+|free:\d+)$/, 'Invalid slot id');

export const CardObservationSchema = z.object({
  slot: SlotIdSchema,
  card: CardSchema.nullable(),
  status: z.enum(['identified', 'unidentified', 'face-down', 'occluded', 'not-visible']),
  confidence: ConfidenceSchema,
  provenance: ProvenanceSchema,
  box: BoxSchema.optional(),
  alternatives: z.array(z.object({ card: CardSchema, score: z.number() })).optional(),
});

export const VariantSchema = z.enum(['nlhe', 'plo4', 'plo5', 'unknown']);
export const StreetSchema = z.enum(['preflop', 'flop', 'turn', 'river', 'showdown', 'unknown']);

export const ValidationIssueSchema = z.object({
  code: z.string(),
  severity: z.enum(['error', 'warning', 'info']),
  message: z.string(),
  slots: z.array(SlotIdSchema).optional(),
});

export const HandActionSchema = z.object({
  seat: z.number().int().nonnegative(),
  street: z.enum(['preflop', 'flop', 'turn', 'river']),
  type: z.enum(['post-small-blind', 'post-big-blind', 'fold', 'check', 'call', 'bet', 'raise']),
  amount: z.number().nonnegative(),
  toAmount: z.number().nonnegative(),
  allIn: z.boolean(),
  provenance: ProvenanceSchema,
});

export const CompletedHandSchema = z.object({
  id: z.string().min(1),
  createdAt: z.string(),
  source: z.enum(['simulation', 'recording', 'camera', 'demo']),
  variant: VariantSchema,
  stakes: z.object({ smallBlind: z.number(), bigBlind: z.number() }).nullable(),
  board: z.array(CardObservationSchema).max(5),
  players: z.array(
    z.object({
      seat: z.number().int(),
      isHero: z.boolean(),
      holeCards: z.array(CardObservationSchema),
      startingStack: z.number().nullable(),
      finalStack: z.number().nullable(),
      won: z.number().nullable(),
      finalStatus: z.enum(['active', 'folded', 'all-in', 'sitting-out', 'empty', 'unknown']),
    }),
  ),
  heroSeat: z.number().int().nullable(),
  actions: z.array(HandActionSchema),
  streetsObserved: z.array(StreetSchema),
  finalPot: z.number().nullable(),
  completeness: z.enum(['complete', 'partial', 'insufficient']),
  missing: z.array(z.string()),
  timeline: z.array(
    z.object({
      t: z.number(),
      mediaTime: z.number().nullable(),
      kind: z.enum(['street', 'card', 'action', 'issue', 'note', 'pot']),
      label: z.string(),
      provenance: ProvenanceSchema,
    }),
  ),
  issues: z.array(ValidationIssueSchema),
});

export type CompletedHandInput = z.infer<typeof CompletedHandSchema>;
