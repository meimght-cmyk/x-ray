import type { BrowserStorageLike } from './secrets.js';

export interface FeatureFlags {
  actionQueueEnabled: boolean;
}

const DEFAULT_FLAGS: FeatureFlags = {
  actionQueueEnabled: false,
};

const STORAGE_KEY = 'xray.feature-flags.v1';

export function defaultFeatureFlags(): FeatureFlags {
  return { ...DEFAULT_FLAGS };
}

export function loadFeatureFlags(storage: BrowserStorageLike): FeatureFlags {
  const raw = storage.getItem(STORAGE_KEY);
  if (raw === null) return defaultFeatureFlags();
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return defaultFeatureFlags();
    const obj = parsed as Record<string, unknown>;
    return {
      actionQueueEnabled:
        typeof obj['actionQueueEnabled'] === 'boolean' ? obj['actionQueueEnabled'] : false,
    };
  } catch {
    return defaultFeatureFlags();
  }
}

export function saveFeatureFlags(flags: FeatureFlags, storage: BrowserStorageLike): void {
  storage.setItem(STORAGE_KEY, JSON.stringify(flags));
}
