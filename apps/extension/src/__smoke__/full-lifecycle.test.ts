import 'fake-indexeddb/auto';

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { scoreAccount, type ReviewDecision, type XAccountSnapshot } from '@xray/scoring';
import { openXRayStorage } from '@xray/storage';
import type { XApiClient, XApiPagedResult, XApiUser } from '@xray/x-api';

import { computeAccountStats } from '../lib/account-stats.js';
import { buildUnfollowAction, runActionQueue } from '../lib/action-queue.js';
import { runApiImport } from '../lib/api-import.js';
import { rowsToCsv } from '../lib/csv.js';
import { importAccounts } from '../lib/import.js';
import { refreshFromStorage } from '../lib/scoring-pipeline.js';
import type { ScoredRow } from '../types.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const FIXTURES_DIR = join(HERE, '../../../../fixtures');
const NOW = new Date('2026-04-26T13:00:00Z');

function readJson<T>(file: string): T {
  return JSON.parse(readFileSync(join(FIXTURES_DIR, file), 'utf8')) as T;
}

describe('xray full lifecycle (smoke)', () => {
  it('drives import → score → decide → CSV → API → action queue end-to-end', async () => {
    const log: string[] = [];
    const note = (msg: string): void => {
      log.push(msg);
    };

    // 1. Open IndexedDB ────────────────────────────────────────────────
    const storage = await openXRayStorage({ name: `smoke-${Date.now()}` });
    note('storage opened');

    // 2. Import the bundled fixtures the same way the UI does ──────────
    const followers = readJson<XAccountSnapshot[]>('followers.sample.json');
    const following = readJson<XAccountSnapshot[]>('following.sample.json');
    const imp = await importAccounts(storage, [...followers, ...following], 'fixture', NOW);
    note(`imported ${imp.count} accounts (runId=${imp.runId})`);

    // 3. Run the refresh pipeline (scores everything) ──────────────────
    const refresh = await refreshFromStorage(storage, NOW);
    note(
      `scored ${refresh.scores.size} accounts (rescored=${refresh.rescored}, dropped=${refresh.droppedStaleScores})`,
    );
    expect(refresh.scores.size).toBe(8);

    // 4. Build ScoredRow[] like the UI does ────────────────────────────
    const rows: ScoredRow[] = refresh.accounts.map((a) => {
      const score = refresh.scores.get(a.id);
      if (!score) throw new Error(`no score for ${a.id}`);
      const decision: ReviewDecision = refresh.decisions.get(a.id) ?? {
        userId: a.id,
        decision: 'unknown',
        updatedAt: NOW.toISOString(),
      };
      return { account: a, score, decision };
    });

    // 5. Compute dashboard stats ───────────────────────────────────────
    const stats = computeAccountStats(rows);
    note(
      `dashboard: quality=${stats.qualityScore}/100 (${stats.qualityTier}) · real=${stats.likelyReal} · review=${stats.review} · bot=${stats.likelyBot} · mutuals=${stats.mutuals}`,
    );
    expect(stats.total).toBe(8);
    expect(stats.qualityScore).toBeGreaterThan(0);

    // 6. Mark one account as trusted, re-score it ──────────────────────
    const target = rows[0];
    if (!target) throw new Error('no rows');
    const trusted: ReviewDecision = {
      userId: target.account.id,
      decision: 'trusted',
      updatedAt: NOW.toISOString(),
    };
    await storage.decisions.put(trusted);
    await storage.audit.log({
      type: 'decision_set',
      userId: target.account.id,
      occurredAt: NOW.toISOString(),
      payload: { decision: 'trusted' },
    });
    const reScored = scoreAccount(target.account, trusted, { now: NOW });
    await storage.scores.put(reScored);
    note(
      `marked @${target.account.username} trusted → re-scored: ${reScored.score} (${reScored.label})`,
    );

    // 7. Export CSV ────────────────────────────────────────────────────
    const csv = rowsToCsv(rows);
    const lines = csv.split('\r\n');
    note(`CSV: ${lines.length} lines · ${csv.length} bytes`);
    expect(lines[0]).toContain('id,username');
    expect(csv).not.toMatch(/Bearer\s/);

    // 8. Mock X API and run an API import ──────────────────────────────
    const apiPages: XApiUser[][] = [
      [
        {
          id: '3000000001',
          username: 'real_api_follower',
          name: 'Real Follower',
          public_metrics: { followers_count: 5000, following_count: 200, tweet_count: 8000 },
          verified: false,
        },
      ],
    ];
    let pageIdx = 0;
    const mockClient: XApiClient = {
      getMe: () =>
        Promise.resolve({
          data: { id: 'me', username: 'me', name: 'Me' },
          rateLimit: { limit: 15, remaining: 14 },
        }),
      getFollowers: () => {
        const data = apiPages[pageIdx] ?? [];
        pageIdx += 1;
        const result: XApiPagedResult<XApiUser> = {
          data,
          rateLimit: { limit: 15, remaining: 14 - pageIdx },
        };
        return Promise.resolve(result);
      },
      getFollowing: () => Promise.resolve({ data: [], rateLimit: {} }),
      unfollow: () => Promise.resolve({ rateLimit: {} }),
    };
    const apiImportResult = await runApiImport({
      client: mockClient,
      storage,
      source: 'followers',
      ownerUserId: 'me',
      now: () => NOW,
    });
    note(
      `mock API import: fetched=${apiImportResult.totalFetched}, finished=${apiImportResult.finished}`,
    );
    expect(apiImportResult.finished).toBe(true);

    // 9. Run the action queue with a mock client ───────────────────────
    let unfollowAttempts = 0;
    const queueClient: XApiClient = {
      getMe: () =>
        Promise.resolve({ data: { id: 'me', username: 'me', name: 'Me' }, rateLimit: {} }),
      getFollowers: () => Promise.resolve({ data: [], rateLimit: {} }),
      getFollowing: () => Promise.resolve({ data: [], rateLimit: {} }),
      unfollow: () => {
        unfollowAttempts += 1;
        return Promise.resolve({ rateLimit: { limit: 50, remaining: 50 - unfollowAttempts } });
      },
    };
    const actions = [
      buildUnfollowAction({
        targetUserId: '2000000003',
        targetUsername: 'growth_hack_bro',
        now: NOW,
      }),
    ];
    const queueResult = await runActionQueue({
      client: queueClient,
      storage,
      ownerUserId: 'me',
      actions,
      delayBetweenMs: 0,
      sleep: () => Promise.resolve(),
      now: () => NOW,
    });
    note(
      `action queue: completed=${queueResult.completed}, failed=${queueResult.failed}, skipped=${queueResult.skipped}`,
    );
    expect(queueResult.completed).toBe(1);

    // 10. Inspect audit log ────────────────────────────────────────────
    const events = await storage.audit.list();
    const types = [...new Set(events.map((e) => e.type))].sort();
    note(`audit log: ${events.length} events · types: ${types.join(', ')}`);
    expect(events.length).toBeGreaterThan(5);

    storage.close();

    // Print the run report to stdout via console.log.
    console.log('\n──────────── smoke run report ────────────');
    for (const line of log) {
      console.log(`  ✓ ${line}`);
    }
    console.log('───────────────────────────────────────────\n');
  });
});
