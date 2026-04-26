import 'fake-indexeddb/auto';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  SCORING_MODEL_VERSION,
  type BotScore,
  type XAccountSnapshot,
} from '@xray/scoring';
import { openXRayStorage, type XRayStorage } from '@xray/storage';

import { refreshFromStorage } from './scoring-pipeline.js';

const NOW = new Date('2026-04-26T00:00:00Z');

function makeAccount(id: string, overrides: Partial<XAccountSnapshot> = {}): XAccountSnapshot {
  return {
    id,
    username: `user-${id}`,
    relationship: { mutual: false },
    source: 'manual',
    capturedAt: NOW.toISOString(),
    ...overrides,
  };
}

function makeStaleScore(userId: string): BotScore {
  return {
    userId,
    score: 99,
    label: 'likely_bot',
    confidence: 'high',
    reasons: [],
    modelVersion: '0.0.1-old',
    scoredAt: NOW.toISOString(),
  };
}

describe('refreshFromStorage', () => {
  let storage: XRayStorage;
  let dbCounter = 0;

  beforeEach(async () => {
    dbCounter += 1;
    storage = await openXRayStorage({ name: `pipeline-test-db-${dbCounter}` });
  });

  afterEach(() => {
    storage.close();
  });

  it('scores newly imported accounts', async () => {
    await storage.accounts.upsertMany([makeAccount('1'), makeAccount('2')]);

    const result = await refreshFromStorage(storage, NOW);

    expect(result.rescored).toBe(2);
    expect(result.scores.size).toBe(2);
    for (const score of result.scores.values()) {
      expect(score.modelVersion).toBe(SCORING_MODEL_VERSION);
    }
  });

  it('drops scores from a stale model version and re-scores those accounts', async () => {
    await storage.accounts.upsertMany([makeAccount('1'), makeAccount('2')]);
    await storage.scores.putMany([makeStaleScore('1'), makeStaleScore('2')]);

    const result = await refreshFromStorage(storage, NOW);

    expect(result.droppedStaleScores).toBe(2);
    expect(result.rescored).toBe(2);
    const persisted = await storage.scores.list();
    expect(persisted.every((s) => s.modelVersion === SCORING_MODEL_VERSION)).toBe(true);
  });

  it('keeps current-version scores untouched', async () => {
    await storage.accounts.upsertMany([makeAccount('1')]);
    const fresh: BotScore = {
      userId: '1',
      score: 0,
      label: 'likely_real',
      confidence: 'high',
      reasons: [],
      modelVersion: SCORING_MODEL_VERSION,
      scoredAt: '2025-01-01T00:00:00Z',
    };
    await storage.scores.put(fresh);

    const result = await refreshFromStorage(storage, NOW);

    expect(result.rescored).toBe(0);
    expect(result.droppedStaleScores).toBe(0);
    const stored = await storage.scores.get('1');
    expect(stored?.scoredAt).toBe('2025-01-01T00:00:00Z');
  });

  it('returns a decisions map keyed by userId', async () => {
    await storage.accounts.upsertMany([makeAccount('1')]);
    await storage.decisions.put({
      userId: '1',
      decision: 'trusted',
      updatedAt: NOW.toISOString(),
    });

    const result = await refreshFromStorage(storage, NOW);
    expect(result.decisions.get('1')?.decision).toBe('trusted');
  });

  it('logs a rescore audit event when scoring happens', async () => {
    await storage.accounts.upsertMany([makeAccount('1')]);
    await refreshFromStorage(storage, NOW);

    const events = await storage.audit.list();
    expect(events.some((e) => e.type === 'rescore')).toBe(true);
  });

  it('does not log a rescore event when nothing needs scoring', async () => {
    const result = await refreshFromStorage(storage, NOW);
    expect(result.rescored).toBe(0);
    const events = await storage.audit.list();
    expect(events.some((e) => e.type === 'rescore')).toBe(false);
  });
});
