import Dexie, { type Table } from 'dexie';
import {
  type BenchmarkResult,
  type CompletedHand,
  type FrameObservation,
  type PokerVariant,
} from '@rivervanta/shared';

/** A locally stored analysis or simulation session. Nothing leaves the device. */
export interface SessionRecord {
  readonly id: string;
  readonly kind: 'recording' | 'camera' | 'simulation' | 'demo';
  readonly createdAt: string;
  readonly title: string;
  readonly variant: PokerVariant;
  readonly status: CompletedHand['completeness'];
  readonly meanConfidence: number | null;
  readonly recognizedCards: readonly string[];
  readonly missing: readonly string[];
  readonly observations: number;
  readonly hand: CompletedHand | null;
  /** Downsampled observation timeline (capped to keep storage small). */
  readonly frames: readonly FrameObservation[];
}

export class RiverVantaDB extends Dexie {
  sessions!: Table<SessionRecord, string>;
  benchmarks!: Table<BenchmarkResult, string>;

  constructor(name = 'rivervanta') {
    super(name);
    this.version(1).stores({
      sessions: 'id, createdAt, kind',
      benchmarks: 'id, createdAt, suite',
    });
  }
}

export const db = new RiverVantaDB();

export const MAX_STORED_FRAMES = 300;

function thinFrames(frames: readonly FrameObservation[]): FrameObservation[] {
  if (frames.length <= MAX_STORED_FRAMES) return [...frames];
  const step = frames.length / MAX_STORED_FRAMES;
  return Array.from({ length: MAX_STORED_FRAMES }, (_, i) => frames[Math.floor(i * step)]!);
}

export async function saveSession(
  record: SessionRecord,
  database: RiverVantaDB = db,
): Promise<string> {
  await database.sessions.put({ ...record, frames: thinFrames(record.frames) });
  return record.id;
}

export async function listSessions(
  limit = 100,
  database: RiverVantaDB = db,
): Promise<SessionRecord[]> {
  return database.sessions.orderBy('createdAt').reverse().limit(limit).toArray();
}

export async function deleteSession(id: string, database: RiverVantaDB = db): Promise<void> {
  await database.sessions.delete(id);
}

export async function clearAllData(database: RiverVantaDB = db): Promise<void> {
  await database.transaction('rw', database.sessions, database.benchmarks, async () => {
    await database.sessions.clear();
    await database.benchmarks.clear();
  });
}

export async function saveBenchmark(
  result: BenchmarkResult,
  database: RiverVantaDB = db,
): Promise<void> {
  await database.benchmarks.put(result);
}

export async function listBenchmarks(database: RiverVantaDB = db): Promise<BenchmarkResult[]> {
  return database.benchmarks.orderBy('createdAt').reverse().limit(20).toArray();
}

export function exportSessionJson(record: SessionRecord): string {
  return JSON.stringify(
    {
      format: 'rivervanta.session',
      version: 1,
      exportedAt: new Date().toISOString(),
      session: record,
    },
    null,
    2,
  );
}
