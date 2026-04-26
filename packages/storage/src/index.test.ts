import 'fake-indexeddb/auto';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { BotScore, ReviewDecision, XAccountSnapshot } from '@xray/scoring';

import {
  openXRayStorage,
  STORAGE_SCHEMA_VERSION,
  type AuditEvent,
  type XRayStorage,
} from './index.js';

let dbCounter = 0;
const NOW = new Date('2026-04-26T00:00:00Z');

function makeAccount(overrides: Partial<XAccountSnapshot> = {}): XAccountSnapshot {
  return {
    id: 'a-1',
    username: 'alice',
    relationship: { mutual: false },
    source: 'manual',
    capturedAt: NOW.toISOString(),
    ...overrides,
  };
}

function makeScore(overrides: Partial<BotScore> = {}): BotScore {
  return {
    userId: 'a-1',
    score: 0,
    label: 'likely_real',
    confidence: 'high',
    reasons: [],
    modelVersion: '0.1.0',
    scoredAt: NOW.toISOString(),
    ...overrides,
  };
}

function makeDecision(overrides: Partial<ReviewDecision> = {}): ReviewDecision {
  return {
    userId: 'a-1',
    decision: 'unknown',
    updatedAt: NOW.toISOString(),
    ...overrides,
  };
}

describe('openXRayStorage', () => {
  let storage: XRayStorage;

  beforeEach(async () => {
    dbCounter += 1;
    storage = await openXRayStorage({ name: `test-db-${dbCounter}` });
  });

  afterEach(() => {
    storage.close();
  });

  it('exposes the schema version constant', () => {
    expect(STORAGE_SCHEMA_VERSION).toBe(1);
  });

  it('opens with the given name', () => {
    expect(storage.name).toBe(`test-db-${dbCounter}`);
  });

  describe('accounts store', () => {
    it('upserts and retrieves an account by id', async () => {
      await storage.accounts.upsert(makeAccount({ id: '1', username: 'alice' }));
      const got = await storage.accounts.get('1');
      expect(got?.username).toBe('alice');
    });

    it('replaces existing account on upsert with same id', async () => {
      await storage.accounts.upsert(makeAccount({ id: '1', username: 'alice' }));
      await storage.accounts.upsert(makeAccount({ id: '1', username: 'alice_v2' }));
      const got = await storage.accounts.get('1');
      expect(got?.username).toBe('alice_v2');
      expect(await storage.accounts.count()).toBe(1);
    });

    it('upsertMany inserts every account in one transaction', async () => {
      await storage.accounts.upsertMany([
        makeAccount({ id: '1' }),
        makeAccount({ id: '2' }),
        makeAccount({ id: '3' }),
      ]);
      expect(await storage.accounts.count()).toBe(3);
    });

    it('lists every stored account', async () => {
      await storage.accounts.upsertMany([makeAccount({ id: '1' }), makeAccount({ id: '2' })]);
      const list = await storage.accounts.list();
      expect(list.map((a) => a.id).sort()).toEqual(['1', '2']);
    });

    it('deletes an account by id', async () => {
      await storage.accounts.upsert(makeAccount({ id: '1' }));
      await storage.accounts.delete('1');
      expect(await storage.accounts.get('1')).toBeUndefined();
    });

    it('returns undefined for missing accounts', async () => {
      expect(await storage.accounts.get('nope')).toBeUndefined();
    });
  });

  describe('scores store', () => {
    it('persists a score with its model version', async () => {
      await storage.scores.put(makeScore({ userId: '1', modelVersion: '0.1.0' }));
      const got = await storage.scores.get('1');
      expect(got?.modelVersion).toBe('0.1.0');
    });

    it('lists scores filtered by model version', async () => {
      await storage.scores.putMany([
        makeScore({ userId: '1', modelVersion: '0.1.0' }),
        makeScore({ userId: '2', modelVersion: '0.1.0' }),
        makeScore({ userId: '3', modelVersion: '0.2.0' }),
      ]);
      const v01 = await storage.scores.listByModelVersion('0.1.0');
      const v02 = await storage.scores.listByModelVersion('0.2.0');
      expect(v01).toHaveLength(2);
      expect(v02).toHaveLength(1);
    });

    it('deleteOtherThanVersion drops stale scores and returns the count', async () => {
      await storage.scores.putMany([
        makeScore({ userId: '1', modelVersion: '0.1.0' }),
        makeScore({ userId: '2', modelVersion: '0.1.0' }),
        makeScore({ userId: '3', modelVersion: '0.2.0' }),
        makeScore({ userId: '4', modelVersion: '0.0.5' }),
      ]);
      const removed = await storage.scores.deleteOtherThanVersion('0.1.0');
      expect(removed).toBe(2);
      const remaining = await storage.scores.list();
      expect(remaining.map((s) => s.userId).sort()).toEqual(['1', '2']);
    });
  });

  describe('decisions store', () => {
    it('persists a decision and reads it back', async () => {
      await storage.decisions.put(makeDecision({ userId: '1', decision: 'trusted' }));
      const got = await storage.decisions.get('1');
      expect(got?.decision).toBe('trusted');
    });

    it('lists decisions filtered by decision label', async () => {
      await storage.decisions.put(makeDecision({ userId: '1', decision: 'trusted' }));
      await storage.decisions.put(makeDecision({ userId: '2', decision: 'bot' }));
      await storage.decisions.put(makeDecision({ userId: '3', decision: 'trusted' }));
      const trusted = await storage.decisions.listByDecision('trusted');
      expect(trusted.map((d) => d.userId).sort()).toEqual(['1', '3']);
    });

    it('deletes a decision by userId', async () => {
      await storage.decisions.put(makeDecision({ userId: '1', decision: 'trusted' }));
      await storage.decisions.delete('1');
      expect(await storage.decisions.get('1')).toBeUndefined();
    });
  });

  describe('audit store', () => {
    it('returns an auto-incremented id when logging an event', async () => {
      const id1 = await storage.audit.log({
        type: 'decision_set',
        userId: '1',
        occurredAt: '2026-04-26T00:00:00Z',
      });
      const id2 = await storage.audit.log({
        type: 'decision_cleared',
        userId: '1',
        occurredAt: '2026-04-26T00:01:00Z',
      });
      expect(id2).toBeGreaterThan(id1);
    });

    it('lists events newest-first', async () => {
      await storage.audit.log({ type: 'import_started', occurredAt: '2026-04-26T00:00:00Z' });
      await storage.audit.log({ type: 'import_completed', occurredAt: '2026-04-26T00:05:00Z' });
      const events = await storage.audit.list();
      expect(events[0]?.type).toBe('import_completed');
      expect(events[1]?.type).toBe('import_started');
    });

    it('respects the limit option', async () => {
      const events: AuditEvent[] = Array.from({ length: 5 }, (_, i) => ({
        type: 'rescore' as const,
        occurredAt: `2026-04-26T00:0${i}:00Z`,
      }));
      for (const event of events) {
        await storage.audit.log(event);
      }
      const limited = await storage.audit.list({ limit: 2 });
      expect(limited).toHaveLength(2);
    });
  });

  describe('imports store', () => {
    it('records start → complete with status transition and accountCount', async () => {
      const id = await storage.imports.start('fixture', NOW);
      const finishedAt = new Date('2026-04-26T00:00:30Z');
      await storage.imports.complete(id, 42, finishedAt);
      const got = await storage.imports.get(id);
      expect(got?.status).toBe('completed');
      expect(got?.accountCount).toBe(42);
      expect(got?.finishedAt).toBe(finishedAt.toISOString());
    });

    it('records start → fail with error message', async () => {
      const id = await storage.imports.start('csv', NOW);
      await storage.imports.fail(id, 'invalid CSV header', NOW);
      const got = await storage.imports.get(id);
      expect(got?.status).toBe('failed');
      expect(got?.errorMessage).toBe('invalid CSV header');
    });

    it('lists imports newest-first', async () => {
      await storage.imports.start('fixture', new Date('2026-04-26T00:00:00Z'));
      await storage.imports.start('csv', new Date('2026-04-26T00:01:00Z'));
      const list = await storage.imports.list();
      expect(list[0]?.source).toBe('csv');
      expect(list[1]?.source).toBe('fixture');
    });

    it('is a no-op when completing or failing a missing id', async () => {
      await storage.imports.complete(999, 0);
      await storage.imports.fail(999, 'whatever');
      expect(await storage.imports.get(999)).toBeUndefined();
    });
  });

  describe('reset', () => {
    it('clears every store', async () => {
      await storage.accounts.upsert(makeAccount({ id: '1' }));
      await storage.scores.put(makeScore({ userId: '1' }));
      await storage.decisions.put(makeDecision({ userId: '1', decision: 'bot' }));
      await storage.audit.log({ type: 'decision_set', occurredAt: NOW.toISOString() });
      await storage.imports.start('fixture', NOW);

      await storage.reset();

      expect(await storage.accounts.count()).toBe(0);
      expect(await storage.scores.list()).toHaveLength(0);
      expect(await storage.decisions.list()).toHaveLength(0);
      expect(await storage.audit.list()).toHaveLength(0);
      expect(await storage.imports.list()).toHaveLength(0);
    });
  });

  describe('persistence across reopen', () => {
    it('round-trips data through close/reopen', async () => {
      await storage.accounts.upsert(makeAccount({ id: '1', username: 'alice' }));
      const dbName = storage.name;
      storage.close();

      const reopened = await openXRayStorage({ name: dbName });
      const got = await reopened.accounts.get('1');
      expect(got?.username).toBe('alice');
      reopened.close();
    });
  });
});
