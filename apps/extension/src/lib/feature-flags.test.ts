import { describe, expect, it } from 'vitest';

import {
  defaultFeatureFlags,
  loadFeatureFlags,
  saveFeatureFlags,
} from './feature-flags.js';
import type { BrowserStorageLike } from './secrets.js';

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

describe('feature flags', () => {
  it('defaults actionQueueEnabled to false', () => {
    expect(defaultFeatureFlags().actionQueueEnabled).toBe(false);
  });

  it('returns defaults when nothing has been saved', () => {
    const store = new MemoryStorage();
    expect(loadFeatureFlags(store)).toEqual({ actionQueueEnabled: false });
  });

  it('round-trips through save/load', () => {
    const store = new MemoryStorage();
    saveFeatureFlags({ actionQueueEnabled: true }, store);
    expect(loadFeatureFlags(store).actionQueueEnabled).toBe(true);
  });

  it('returns defaults on malformed JSON', () => {
    const store = new MemoryStorage();
    store.setItem('xray.feature-flags.v1', '{not-json');
    expect(loadFeatureFlags(store)).toEqual({ actionQueueEnabled: false });
  });

  it('coerces a non-boolean actionQueueEnabled to false', () => {
    const store = new MemoryStorage();
    store.setItem(
      'xray.feature-flags.v1',
      JSON.stringify({ actionQueueEnabled: 'yes' }),
    );
    expect(loadFeatureFlags(store).actionQueueEnabled).toBe(false);
  });
});
