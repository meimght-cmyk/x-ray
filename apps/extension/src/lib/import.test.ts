import 'fake-indexeddb/auto';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { openXRayStorage, type XRayStorage } from '@xray/storage';

import {
  ImportValidationError,
  importAccounts,
  parseAccountsJson,
  parseXArchiveFile,
} from './import.js';

const NOW = new Date('2026-04-26T00:00:00Z');

const validAccountJson = JSON.stringify([
  {
    id: '1',
    username: 'alice',
    relationship: { mutual: false },
    source: 'manual',
    capturedAt: NOW.toISOString(),
  },
]);

describe('parseAccountsJson', () => {
  it('parses a valid array of accounts', () => {
    const result = parseAccountsJson(validAccountJson);
    expect(result).toHaveLength(1);
    expect(result[0]?.username).toBe('alice');
  });

  it('throws ImportValidationError on malformed JSON', () => {
    expect(() => parseAccountsJson('not-json')).toThrow(ImportValidationError);
  });

  it('throws when the top level is not an array', () => {
    expect(() => parseAccountsJson('{"id": 1}')).toThrow(/array at the top level/);
  });

  it('throws when an entry is not an object', () => {
    expect(() => parseAccountsJson('["string-row"]')).toThrow(/Expected object/);
  });

  it('throws when id is missing', () => {
    const bad = JSON.stringify([
      { username: 'a', relationship: {}, source: 'manual', capturedAt: NOW.toISOString() },
    ]);
    expect(() => parseAccountsJson(bad)).toThrow(/id/);
  });

  it('throws when source is invalid', () => {
    const bad = JSON.stringify([
      { id: '1', username: 'a', relationship: {}, source: 'wat', capturedAt: NOW.toISOString() },
    ]);
    expect(() => parseAccountsJson(bad)).toThrow(/source/);
  });

  it('throws when relationship is missing', () => {
    const bad = JSON.stringify([
      { id: '1', username: 'a', source: 'manual', capturedAt: NOW.toISOString() },
    ]);
    expect(() => parseAccountsJson(bad)).toThrow(/relationship/);
  });

  it('throws when followersCount is negative (zod range check)', () => {
    const bad = JSON.stringify([
      {
        id: '1',
        username: 'a',
        followersCount: -5,
        relationship: {},
        source: 'manual',
        capturedAt: NOW.toISOString(),
      },
    ]);
    expect(() => parseAccountsJson(bad)).toThrow(/followersCount/);
  });
});

describe('parseXArchiveFile', () => {
  it('parses a follower.js archive file with multiple entries', () => {
    const archive = `window.YTD.follower.part0 = [
      { "follower": { "accountId": "111", "userLink": "https://twitter.com/intent/user?user_id=111" } },
      { "follower": { "accountId": "222", "userLink": "https://twitter.com/intent/user?user_id=222" } }
    ]`;
    const result = parseXArchiveFile(archive, { now: NOW });
    expect(result).toHaveLength(2);
    expect(result[0]?.id).toBe('111');
    expect(result[0]?.relationship.followsMe).toBe(true);
    expect(result[0]?.relationship.followedByMe).toBeUndefined();
  });

  it('parses a following.js archive file with followedByMe set', () => {
    const archive = `window.YTD.following.part0 = [
      { "following": { "accountId": "333" } }
    ];`;
    const result = parseXArchiveFile(archive, { now: NOW });
    expect(result).toHaveLength(1);
    expect(result[0]?.id).toBe('333');
    expect(result[0]?.relationship.followedByMe).toBe(true);
    expect(result[0]?.relationship.followsMe).toBeUndefined();
  });

  it('rejects files without the YTD wrapper prefix', () => {
    expect(() => parseXArchiveFile('window.YTD.unknown.part0 = []')).toThrow(/recognised/);
    expect(() => parseXArchiveFile('[]')).toThrow(ImportValidationError);
  });

  it('rejects payloads that are not arrays', () => {
    expect(() =>
      parseXArchiveFile('window.YTD.follower.part0 = {"foo": 1};'),
    ).toThrow(/not an array/);
  });

  it('skips malformed entries silently', () => {
    const archive = `window.YTD.follower.part0 = [
      { "follower": { "accountId": "111" } },
      { "garbage": true },
      "string-row",
      { "follower": { "accountId": "" } }
    ]`;
    const result = parseXArchiveFile(archive, { now: NOW });
    expect(result).toHaveLength(1);
    expect(result[0]?.id).toBe('111');
  });
});

describe('importAccounts', () => {
  let storage: XRayStorage;
  let dbCounter = 0;

  beforeEach(async () => {
    dbCounter += 1;
    storage = await openXRayStorage({ name: `import-test-db-${dbCounter}` });
  });

  afterEach(() => {
    storage.close();
  });

  it('persists accounts and records a completed import run', async () => {
    const accounts = parseAccountsJson(validAccountJson);
    const result = await importAccounts(storage, accounts, 'json', NOW);

    expect(result.count).toBe(1);
    expect(await storage.accounts.count()).toBe(1);

    const run = await storage.imports.get(result.runId);
    expect(run?.status).toBe('completed');
    expect(run?.accountCount).toBe(1);
    expect(run?.source).toBe('json');
  });

  it('logs import_started and import_completed audit events', async () => {
    const accounts = parseAccountsJson(validAccountJson);
    await importAccounts(storage, accounts, 'fixture', NOW);

    const events = await storage.audit.list();
    const types = events.map((e) => e.type);
    expect(types).toContain('import_started');
    expect(types).toContain('import_completed');
  });
});
