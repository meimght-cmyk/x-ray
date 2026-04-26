import { useCallback, useEffect, useState } from 'react';

import { createXApiClient, XApiError, type XApiClient, type XApiUser } from '@xray/x-api';

import type { TokenRecord, TokenStore } from './secrets.js';

export interface ApiConnectionState {
  tokenRecord: TokenRecord | null;
  client: XApiClient | null;
  meUser: XApiUser | null;
  meError: string | null;
  verifying: boolean;
  connect(token: string, label?: string): Promise<void>;
  disconnect(): Promise<void>;
}

export function useApiConnection(tokenStore: TokenStore): ApiConnectionState {
  const [tokenRecord, setTokenRecord] = useState<TokenRecord | null>(null);
  const [client, setClient] = useState<XApiClient | null>(null);
  const [meUser, setMeUser] = useState<XApiUser | null>(null);
  const [meError, setMeError] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);

  useEffect(() => {
    void tokenStore.load().then((record) => setTokenRecord(record));
  }, [tokenStore]);

  useEffect(() => {
    if (!tokenRecord) {
      setClient(null);
      setMeUser(null);
      setMeError(null);
      return;
    }
    let cancelled = false;
    const c = createXApiClient({ bearerToken: tokenRecord.token });
    setClient(c);
    setVerifying(true);
    c.getMe()
      .then(({ data }) => {
        if (cancelled) return;
        setMeUser(data);
        setMeError(null);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setMeUser(null);
        if (err instanceof XApiError) {
          setMeError(`X API ${err.status}: ${err.message}`);
        } else {
          setMeError(err instanceof Error ? err.message : 'unknown error');
        }
      })
      .finally(() => {
        if (!cancelled) setVerifying(false);
      });
    return (): void => {
      cancelled = true;
    };
  }, [tokenRecord]);

  const connect = useCallback(
    async (token: string, label?: string): Promise<void> => {
      const record: TokenRecord = {
        token,
        ...(label !== undefined && label.length > 0 ? { label } : {}),
        savedAt: new Date().toISOString(),
      };
      await tokenStore.save(record);
      setTokenRecord(record);
    },
    [tokenStore],
  );

  const disconnect = useCallback(async (): Promise<void> => {
    await tokenStore.clear();
    setTokenRecord(null);
  }, [tokenStore]);

  return { tokenRecord, client, meUser, meError, verifying, connect, disconnect };
}
