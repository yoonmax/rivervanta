import { beforeEach, describe, expect, it } from 'vitest';
import { advanceBots, completedHandFromSimulation, createHand } from '@rivervanta/game-state';
import {
  RiverVantaDB,
  MAX_STORED_FRAMES,
  clearAllData,
  deleteSession,
  exportSessionJson,
  listSessions,
  saveSession,
  type SessionRecord,
} from './db';
import { parseSessionExport } from './session-import';

function record(id: string, createdAt: string, frames = 0): SessionRecord {
  const state = advanceBots(
    createHand({
      seed: 3,
      players: [
        { label: 'Hero', stack: 100, isHero: true },
        { label: 'B', stack: 100 },
      ],
      dealerSeat: 0,
      smallBlind: 1,
      bigBlind: 2,
    }),
    null,
  );
  return {
    id,
    kind: 'simulation',
    createdAt,
    title: `Session ${id}`,
    variant: 'nlhe',
    status: 'complete',
    meanConfidence: 1,
    recognizedCards: ['As'],
    missing: [],
    observations: frames,
    hand: completedHandFromSimulation(state),
    frames: Array.from({ length: frames }, (_, i) => ({
      frameId: i,
      timestamp: i,
      mediaTime: null,
      status: 'ok' as const,
      table: null,
      issues: [],
      meanConfidence: null,
    })),
  };
}

describe('local persistence (IndexedDB)', () => {
  let db: RiverVantaDB;
  beforeEach(async () => {
    db = new RiverVantaDB(`test-${Math.random()}`);
    await db.open();
  });

  it('stores, lists newest first and deletes sessions', async () => {
    await saveSession(record('a', '2026-01-01T00:00:00Z'), db);
    await saveSession(record('b', '2026-02-01T00:00:00Z'), db);
    expect((await listSessions(10, db)).map((s) => s.id)).toEqual(['b', 'a']);
    await deleteSession('b', db);
    expect((await listSessions(10, db)).map((s) => s.id)).toEqual(['a']);
  });

  it('caps stored timelines to keep storage bounded', async () => {
    await saveSession(record('big', '2026-01-01T00:00:00Z', MAX_STORED_FRAMES * 3), db);
    const [s] = await listSessions(1, db);
    expect(s!.frames.length).toBe(MAX_STORED_FRAMES);
  });

  it('clears all data', async () => {
    await saveSession(record('a', '2026-01-01T00:00:00Z'), db);
    await clearAllData(db);
    expect(await listSessions(10, db)).toEqual([]);
  });

  it('round-trips exports and rejects malformed imports', () => {
    const r = record('x', '2026-01-01T00:00:00Z');
    expect(parseSessionExport(exportSessionJson(r)).id).toBe('x');
    expect(() => parseSessionExport('not json')).toThrow(/valid JSON/);
    expect(() => parseSessionExport(JSON.stringify({ format: 'other' }))).toThrow(
      /Not a RiverVanta/,
    );
  });
});
