export interface TokenRecord {
  token: string;
  label?: string;
  savedAt: string;
}

export interface BrowserStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface TokenStore {
  load(): Promise<TokenRecord | null>;
  save(record: TokenRecord): Promise<void>;
  clear(): Promise<void>;
}

const STORAGE_KEY = 'xray.bearer-token.v1';

export function createLocalStorageTokenStore(storage: BrowserStorageLike): TokenStore {
  return {
    async load(): Promise<TokenRecord | null> {
      const raw = storage.getItem(STORAGE_KEY);
      if (raw === null) return null;
      try {
        const parsed: unknown = JSON.parse(raw);
        if (
          typeof parsed === 'object' &&
          parsed !== null &&
          typeof (parsed as { token?: unknown }).token === 'string' &&
          typeof (parsed as { savedAt?: unknown }).savedAt === 'string'
        ) {
          return parsed as TokenRecord;
        }
        return null;
      } catch {
        return null;
      }
    },
    async save(record: TokenRecord): Promise<void> {
      storage.setItem(STORAGE_KEY, JSON.stringify(record));
    },
    async clear(): Promise<void> {
      storage.removeItem(STORAGE_KEY);
    },
  };
}
