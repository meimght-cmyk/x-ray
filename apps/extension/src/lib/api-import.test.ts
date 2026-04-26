import 'fake-indexeddb/auto';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { openXRayStorage, type XRayStorage } from '@xray/storage';
import type { RateLimitInfo, XApiClient, XApiPagedResult, XApiUser } from '@xray/x-api';

import { runApiImport } from './api-import.js';

interface PageScript {
  data: XApiUser[];
  paginationToken?: string;
  rateLimit?: RateLimitInfo;
}

function makeFakeClient(pages: PageScript[]): {
  client: XApiClient;
  followerCalls: Array<{ userId: string; token?: string }>;
  followingCalls: Array<{ userId: string; token?: string }>;
} {
  let i = 0;
  const followerCalls: Array<{ userId: string; token?: string }> = [];
  const followingCalls: Array<{ userId: string; token?: string }> = [];

  const next = (): XApiPagedResult<XApiUser> => {
    const page = pages[i++];
    if (!page) throw new Error(`out of mock pages at index ${i}`);
    return {
      data: page.data,
      ...(page.paginationToken !== undefined ? { paginationToken: page.paginationToken } : {}),
      rateLimit: page.rateLimit ?? {},
    };
  };

  const client: XApiClient = {
    getMe: () => Promise.resolve({ data: { id: 'me', name: 'me', username: 'me' }, rateLimit: {} }),
    getFollowers: (userId, token) => {
      followerCalls.push({ userId, ...(token !== undefined ? { token } : {}) });
      return Promise.resolve(next());
    },
    getFollowing: (userId, token) => {
      followingCalls.push({ userId, ...(token !== undefined ? { token } : {}) });
      return Promise.resolve(next());
    },
    unfollow: () => Promise.resolve({ rateLimit: {} }),
  };

  return { client, followerCalls, followingCalls };
}

const NOW = new Date('2026-04-26T00:00:00Z');

function user(overrides: Partial<XApiUser>): XApiUser {
  return { id: '0', name: 'unknown', username: 'unknown', ...overrides };
}

describe('runApiImport', () => {
  let storage: XRayStorage;
  let dbCounter = 0;

  beforeEach(async () => {
    dbCounter += 1;
    storage = await openXRayStorage({ name: `api-import-test-${dbCounter}` });
  });

  afterEach(() => {
    storage.close();
  });

  it('imports a single page and marks the import as completed', async () => {
    const { client } = makeFakeClient([
      { data: [user({ id: '1', username: 'a' }), user({ id: '2', username: 'b' })] },
    ]);

    const result = await runApiImport({
      client,
      storage,
      source: 'followers',
      ownerUserId: 'me',
      now: () => NOW,
    });

    expect(result.totalFetched).toBe(2);
    expect(result.finished).toBe(true);
    expect(await storage.accounts.count()).toBe(2);
    const run = await storage.imports.get(result.runId);
    expect(run?.status).toBe('completed');
  });

  it('paginates across multiple pages until no token is returned', async () => {
    const { client, followerCalls } = makeFakeClient([
      { data: [user({ id: '1' })], paginationToken: 't1' },
      { data: [user({ id: '2' })], paginationToken: 't2' },
      { data: [user({ id: '3' })] },
    ]);

    const result = await runApiImport({
      client,
      storage,
      source: 'followers',
      ownerUserId: 'me',
      now: () => NOW,
    });

    expect(result.totalFetched).toBe(3);
    expect(result.finished).toBe(true);
    expect(followerCalls).toEqual([
      { userId: 'me' },
      { userId: 'me', token: 't1' },
      { userId: 'me', token: 't2' },
    ]);
  });

  it('marks followsMe on follower imports', async () => {
    const { client } = makeFakeClient([{ data: [user({ id: '1', username: 'a' })] }]);

    await runApiImport({
      client,
      storage,
      source: 'followers',
      ownerUserId: 'me',
      now: () => NOW,
    });

    const stored = await storage.accounts.get('1');
    expect(stored?.relationship.followsMe).toBe(true);
    expect(stored?.relationship.followedByMe).toBeUndefined();
  });

  it('detects mutuals when an account appears in both lists', async () => {
    // First import as following → followedByMe=true
    const followingMock = makeFakeClient([{ data: [user({ id: '1', username: 'overlap' })] }]);
    await runApiImport({
      client: followingMock.client,
      storage,
      source: 'following',
      ownerUserId: 'me',
      now: () => NOW,
    });

    // Then import as followers → followsMe=true → should merge to mutual=true
    const followersMock = makeFakeClient([{ data: [user({ id: '1', username: 'overlap' })] }]);
    await runApiImport({
      client: followersMock.client,
      storage,
      source: 'followers',
      ownerUserId: 'me',
      now: () => NOW,
    });

    const stored = await storage.accounts.get('1');
    expect(stored?.relationship.followsMe).toBe(true);
    expect(stored?.relationship.followedByMe).toBe(true);
    expect(stored?.relationship.mutual).toBe(true);
  });

  it('reports progress on every page', async () => {
    const { client } = makeFakeClient([
      { data: [user({ id: '1' })], paginationToken: 't1' },
      { data: [user({ id: '2' })] },
    ]);

    const onProgress = vi.fn();
    await runApiImport({
      client,
      storage,
      source: 'following',
      ownerUserId: 'me',
      onProgress,
      now: () => NOW,
    });

    expect(onProgress).toHaveBeenCalledTimes(2);
    expect(onProgress.mock.calls[0]?.[0].fetchedCount).toBe(1);
    expect(onProgress.mock.calls[1]?.[0].fetchedCount).toBe(2);
  });

  it('aborts mid-pagination, keeps already-fetched data, and returns the resume token', async () => {
    const { client } = makeFakeClient([
      { data: [user({ id: '1' })], paginationToken: 'resume-here' },
      { data: [user({ id: '2' })] },
    ]);
    const controller = new AbortController();

    const result = await runApiImport({
      client,
      storage,
      source: 'followers',
      ownerUserId: 'me',
      signal: controller.signal,
      onProgress: () => controller.abort(),
      now: () => NOW,
    });

    expect(result.finished).toBe(false);
    expect(result.lastPaginationToken).toBe('resume-here');
    expect(await storage.accounts.count()).toBe(1);
    const run = await storage.imports.get(result.runId);
    expect(run?.status).toBe('failed');
    expect(run?.errorMessage).toContain('aborted');
  });

  it('records a failed import run when the API throws and re-throws', async () => {
    const client: XApiClient = {
      getMe: () => Promise.resolve({ data: { id: 'me', name: 'me', username: 'me' }, rateLimit: {} }),
      getFollowers: () => Promise.reject(new Error('API exploded')),
      getFollowing: () => Promise.reject(new Error('unreachable')),
      unfollow: () => Promise.resolve({ rateLimit: {} }),
    };

    await expect(
      runApiImport({
        client,
        storage,
        source: 'followers',
        ownerUserId: 'me',
        now: () => NOW,
      }),
    ).rejects.toThrow(/API exploded/);

    const runs = await storage.imports.list();
    expect(runs[0]?.status).toBe('failed');
    expect(runs[0]?.errorMessage).toContain('API exploded');
  });
});
