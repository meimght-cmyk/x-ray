import 'fake-indexeddb/auto';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { openXRayStorage, type XRayStorage } from '@xray/storage';
import { XApiError, type RateLimitInfo, type XApiClient } from '@xray/x-api';

import {
  buildUnfollowAction,
  runActionQueue,
  type QueuedAction,
} from './action-queue.js';

const NOW = new Date('2026-04-26T00:00:00Z');

function makeAction(targetUserId: string, targetUsername: string): QueuedAction {
  return buildUnfollowAction({ targetUserId, targetUsername, now: NOW });
}

interface MockClientOptions {
  unfollow?: (
    src: string,
    target: string,
  ) => Promise<{ rateLimit: RateLimitInfo }> | Promise<never>;
}

function makeMockClient(options: MockClientOptions = {}): XApiClient {
  const defaultUnfollow = (): Promise<{ rateLimit: RateLimitInfo }> =>
    Promise.resolve({ rateLimit: {} });
  return {
    getMe: () =>
      Promise.resolve({ data: { id: 'me', name: 'me', username: 'me' }, rateLimit: {} }),
    getFollowers: () => Promise.resolve({ data: [], rateLimit: {} }),
    getFollowing: () => Promise.resolve({ data: [], rateLimit: {} }),
    unfollow: options.unfollow ?? defaultUnfollow,
  };
}

describe('runActionQueue', () => {
  let storage: XRayStorage;
  let dbCounter = 0;

  beforeEach(async () => {
    dbCounter += 1;
    storage = await openXRayStorage({ name: `action-queue-test-${dbCounter}` });
  });

  afterEach(() => {
    storage.close();
  });

  it('runs a single unfollow action and marks it completed', async () => {
    const action = makeAction('123', 'someone');
    const result = await runActionQueue({
      client: makeMockClient(),
      storage,
      ownerUserId: 'me',
      actions: [action],
      delayBetweenMs: 0,
      now: () => NOW,
    });

    expect(result.completed).toBe(1);
    expect(result.queue[0]?.status).toBe('completed');
    expect(action.status).toBe('queued'); // input is not mutated
  });

  it('runs actions in input order, calling unfollow once per action', async () => {
    const calls: string[] = [];
    const client = makeMockClient({
      unfollow: (_src, target) => {
        calls.push(target);
        return Promise.resolve({ rateLimit: {} });
      },
    });
    const result = await runActionQueue({
      client,
      storage,
      ownerUserId: 'me',
      actions: [makeAction('1', 'a'), makeAction('2', 'b'), makeAction('3', 'c')],
      delayBetweenMs: 0,
      now: () => NOW,
    });

    expect(calls).toEqual(['1', '2', '3']);
    expect(result.completed).toBe(3);
  });

  it('halts immediately on 401 and marks remaining actions as skipped', async () => {
    const client = makeMockClient({
      unfollow: () =>
        Promise.reject(
          new XApiError('Unauthorized', { status: 401, retryable: false }),
        ),
    });
    const actions = [makeAction('1', 'a'), makeAction('2', 'b'), makeAction('3', 'c')];
    const result = await runActionQueue({
      client,
      storage,
      ownerUserId: 'me',
      actions,
      delayBetweenMs: 0,
      now: () => NOW,
    });

    expect(result.haltReason).toBe('auth');
    expect(result.completed).toBe(0);
    expect(result.failed).toBe(1);
    expect(result.skipped).toBe(2);
    expect(result.queue[0]?.status).toBe('failed');
    expect(result.queue[1]?.status).toBe('skipped');
    expect(result.queue[2]?.status).toBe('skipped');
  });

  it('halts immediately on 403 and marks remaining actions as skipped', async () => {
    const client = makeMockClient({
      unfollow: () =>
        Promise.reject(
          new XApiError('Forbidden', { status: 403, retryable: false }),
        ),
    });
    const result = await runActionQueue({
      client,
      storage,
      ownerUserId: 'me',
      actions: [makeAction('1', 'a'), makeAction('2', 'b')],
      delayBetweenMs: 0,
      now: () => NOW,
    });

    expect(result.haltReason).toBe('auth');
    expect(result.skipped).toBe(1);
  });

  it('marks an action failed on a non-auth error and continues with the next', async () => {
    let i = 0;
    const client = makeMockClient({
      unfollow: () => {
        i += 1;
        if (i === 1) {
          return Promise.reject(
            new XApiError('Internal error', { status: 500, retryable: false }),
          );
        }
        return Promise.resolve({ rateLimit: {} });
      },
    });
    const result = await runActionQueue({
      client,
      storage,
      ownerUserId: 'me',
      actions: [makeAction('1', 'a'), makeAction('2', 'b')],
      delayBetweenMs: 0,
      now: () => NOW,
    });

    expect(result.failed).toBe(1);
    expect(result.completed).toBe(1);
    expect(result.queue[0]?.status).toBe('failed');
    expect(result.queue[1]?.status).toBe('completed');
  });

  it('pauses on 429 then retries the same action after the reset window', async () => {
    const sleepCalls: number[] = [];
    const sleepFn = (ms: number): Promise<void> => {
      sleepCalls.push(ms);
      return Promise.resolve();
    };

    let calls = 0;
    const resetAt = new Date(NOW.getTime() + 2000);
    const client = makeMockClient({
      unfollow: () => {
        calls += 1;
        if (calls === 1) {
          return Promise.reject(
            new XApiError('Too many requests', {
              status: 429,
              retryable: true,
              rateLimit: { resetAt },
            }),
          );
        }
        return Promise.resolve({ rateLimit: {} });
      },
    });

    const result = await runActionQueue({
      client,
      storage,
      ownerUserId: 'me',
      actions: [makeAction('1', 'a')],
      delayBetweenMs: 0,
      sleep: sleepFn,
      now: () => NOW,
    });

    expect(result.completed).toBe(1);
    // First sleep is the rate-limit pause; should be ~2000ms (until reset)
    expect(sleepCalls[0]).toBe(2000);
    expect(calls).toBe(2);
  });

  it('emits onProgress for each transition', async () => {
    const onProgress = vi.fn();
    await runActionQueue({
      client: makeMockClient(),
      storage,
      ownerUserId: 'me',
      actions: [makeAction('1', 'a')],
      delayBetweenMs: 0,
      onProgress,
      now: () => NOW,
    });

    // At minimum: queued→in_progress and in_progress→completed
    expect(onProgress.mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it('cancels mid-queue when the abort signal fires', async () => {
    const controller = new AbortController();
    let calls = 0;
    const client = makeMockClient({
      unfollow: () => {
        calls += 1;
        if (calls === 1) controller.abort();
        return Promise.resolve({ rateLimit: {} });
      },
    });
    const result = await runActionQueue({
      client,
      storage,
      ownerUserId: 'me',
      actions: [makeAction('1', 'a'), makeAction('2', 'b'), makeAction('3', 'c')],
      delayBetweenMs: 0,
      signal: controller.signal,
      now: () => NOW,
    });

    expect(result.haltReason).toBe('cancelled');
    expect(result.completed).toBe(1);
    expect(result.skipped).toBe(2);
  });

  it('writes audit events for start, attempts, and finish', async () => {
    await runActionQueue({
      client: makeMockClient(),
      storage,
      ownerUserId: 'me',
      actions: [makeAction('1', 'a'), makeAction('2', 'b')],
      delayBetweenMs: 0,
      now: () => NOW,
    });

    const events = await storage.audit.list();
    const types = events.map((e) => e.type);
    expect(types).toContain('action_queue_started');
    expect(types).toContain('action_attempted');
    expect(types).toContain('action_completed');
    expect(types).toContain('action_queue_finished');
  });
});
