import 'fake-indexeddb/auto';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { openXRayStorage, type XRayStorage } from '@xray/storage';
import { XApiError, type XApiClient } from '@xray/x-api';

import { buildUnfollowAction, runActionQueue } from './action-queue.js';
import { runApiImport } from './api-import.js';
import { rowsToCsv } from './csv.js';
import { importAccounts, parseAccountsJson } from './import.js';
import type { ScoredRow } from '../types.js';

/**
 * A sentinel string that no production code should ever serialize. If the token
 * appears in any audit-event payload, CSV export, or thrown error message,
 * something is leaking secrets.
 */
const TOKEN_SENTINEL = 'BEARER_LEAK_SENTINEL_AAA111BBB222CCC333DDD444';

const NOW = new Date('2026-04-26T00:00:00Z');

function jsonOf(value: unknown): string {
  return JSON.stringify(value);
}

function assertCleanOf(haystack: string, label: string): void {
  expect(haystack, `${label} must not contain the token`).not.toContain(TOKEN_SENTINEL);
  expect(haystack, `${label} must not contain a Bearer-shaped substring`).not.toMatch(
    /Bearer\s+[A-Za-z0-9_-]{20,}/,
  );
}

describe('security: token never leaks to CSV or audit log', () => {
  let storage: XRayStorage;
  let dbCounter = 0;

  beforeEach(async () => {
    dbCounter += 1;
    storage = await openXRayStorage({ name: `security-test-${dbCounter}` });
  });

  afterEach(() => {
    storage.close();
  });

  it('CSV export of a typical row set never contains the token', () => {
    const rows: ScoredRow[] = [
      {
        account: {
          id: '1',
          username: 'sample',
          displayName: 'Sample',
          bio: 'normal bio',
          relationship: { mutual: true },
          source: 'api',
          capturedAt: NOW.toISOString(),
        },
        score: {
          userId: '1',
          score: 0,
          label: 'likely_real',
          confidence: 'high',
          reasons: [],
          modelVersion: '0.1.0',
          scoredAt: NOW.toISOString(),
        },
        decision: { userId: '1', decision: 'trusted', updatedAt: NOW.toISOString() },
      },
    ];

    const csv = rowsToCsv(rows);
    assertCleanOf(csv, 'CSV');
  });

  it('imports + decisions + exports do not write the token to any audit event', async () => {
    // 1. Import via fixture path
    const json = JSON.stringify([
      {
        id: '1',
        username: 'sample',
        relationship: {},
        source: 'manual',
        capturedAt: NOW.toISOString(),
      },
    ]);
    const accounts = parseAccountsJson(json);
    await importAccounts(storage, accounts, 'json', NOW);

    // 2. Mark a decision (writes audit event)
    await storage.decisions.put({
      userId: '1',
      decision: 'trusted',
      updatedAt: NOW.toISOString(),
    });
    await storage.audit.log({
      type: 'decision_set',
      userId: '1',
      occurredAt: NOW.toISOString(),
      payload: { decision: 'trusted' },
    });

    // 3. Storage reset audit
    await storage.audit.log({
      type: 'csv_export',
      occurredAt: NOW.toISOString(),
      payload: { count: 1 },
    });

    const events = await storage.audit.list();
    assertCleanOf(jsonOf(events), 'audit log');
  });

  it('runActionQueue audit events never contain the token even on error paths', async () => {
    const client: XApiClient = {
      getMe: () =>
        Promise.resolve({ data: { id: 'me', name: 'me', username: 'me' }, rateLimit: {} }),
      getFollowers: () => Promise.resolve({ data: [], rateLimit: {} }),
      getFollowing: () => Promise.resolve({ data: [], rateLimit: {} }),
      unfollow: () =>
        Promise.reject(
          new XApiError(`auth failed (token=${TOKEN_SENTINEL})`, {
            status: 401,
            retryable: false,
          }),
        ),
    };

    await runActionQueue({
      client,
      storage,
      ownerUserId: 'me',
      actions: [buildUnfollowAction({ targetUserId: '99', targetUsername: 'oops', now: NOW })],
      delayBetweenMs: 0,
      now: () => NOW,
    });

    const events = await storage.audit.list();
    // The XApiError above intentionally embeds the sentinel in its message to
    // simulate a server returning a token-shaped string. The action queue must
    // not propagate that into the audit log payload.
    assertCleanOf(jsonOf(events), 'action queue audit log');
  });

  it('runApiImport never writes the token, even when the API client throws an error containing it', async () => {
    const client: XApiClient = {
      getMe: () =>
        Promise.resolve({ data: { id: 'me', name: 'me', username: 'me' }, rateLimit: {} }),
      getFollowers: () =>
        Promise.reject(
          new XApiError(`Bearer ${TOKEN_SENTINEL} rejected`, {
            status: 500,
            retryable: false,
          }),
        ),
      getFollowing: () =>
        Promise.reject(new Error(`network failure with token=${TOKEN_SENTINEL}`)),
      unfollow: () => Promise.resolve({ rateLimit: {} }),
    };

    await runApiImport({
      client,
      storage,
      source: 'followers',
      ownerUserId: 'me',
      now: () => NOW,
    }).catch(() => undefined);

    const events = await storage.audit.list();
    assertCleanOf(jsonOf(events), 'api import audit log');
  });
});
