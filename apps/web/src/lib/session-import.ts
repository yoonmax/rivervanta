import { z } from 'zod';
import { CompletedHandSchema } from '@rivervanta/shared';
import type { SessionRecord } from './db';

/** Validation for imported session files (loaded lazily: zod is only needed here). */
const ExportSchema = z.object({
  format: z.literal('rivervanta.session'),
  version: z.literal(1),
  session: z
    .object({
      id: z.string(),
      kind: z.enum(['recording', 'camera', 'simulation', 'demo']),
      createdAt: z.string(),
      title: z.string(),
      hand: CompletedHandSchema.nullable(),
    })
    .passthrough(),
});

/** Validates an exported session file. Throws a readable error on invalid input. */
export function parseSessionExport(text: string): SessionRecord {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error('File is not valid JSON.');
  }
  const parsed = ExportSchema.safeParse(json);
  if (!parsed.success)
    throw new Error(
      `Not a RiverVanta session export: ${parsed.error.issues[0]?.message ?? 'invalid'}`,
    );
  return parsed.data.session as unknown as SessionRecord;
}
