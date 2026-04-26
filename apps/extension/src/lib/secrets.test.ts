import { beforeEach, describe, expect, it } from 'vitest';

import {
  createLocalStorageTokenStore,
  type BrowserStorageLike,
  type TokenStore,
} from './secrets.js';

class MemoryStorage implements BrowserStorageLike {
  private data = new Map<string, string>();

  getItem(key: string): string | null {
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.data.set(key, value);
  }
  removeItem(key: string): void {
    this.data.delete(key);
  }
}

describe('localStorage token store', () => {
  let store: TokenStore;
  let backing: MemoryStorage;

  beforeEach(() => {
    backing = new MemoryStorage();
    store = createLocalStorageTokenStore(backing);
  });

  it('returns null when no token has been saved', async () => {
    expect(await store.load()).toBeNull();
  });

  it('round-trips a token through save/load', async () => {
    await store.save({ token: 'secret', label: 'personal', savedAt: '2026-04-26T00:00:00Z' });
    const got = await store.load();
    expect(got?.token).toBe('secret');
    expect(got?.label).toBe('personal');
  });

  it('returns null on malformed JSON', async () => {
    backing.setItem('xray.bearer-token.v1', '{not-json');
    expect(await store.load()).toBeNull();
  });

  it('returns null on a structurally invalid record', async () => {
    backing.setItem('xray.bearer-token.v1', JSON.stringify({ token: 123 }));
    expect(await store.load()).toBeNull();
  });

  it('clear() removes the token', async () => {
    await store.save({ token: 'x', savedAt: '2026-04-26T00:00:00Z' });
    await store.clear();
    expect(await store.load()).toBeNull();
  });
});
