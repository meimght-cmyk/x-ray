import type { XAccountSnapshot } from '@xray/scoring';
import type { XRayStorage } from '@xray/storage';
import type { RateLimitInfo, XApiClient, XApiUser } from '@xray/x-api';

import { mergeSnapshotRelationship, xApiUserToSnapshot, type ApiListSource } from './api-mapping.js';
import { scrubSecrets } from './sanitize.js';

export interface ApiImportProgress {
  source: ApiListSource;
  fetchedCount: number;
  paginationToken?: string;
  rateLimit: RateLimitInfo;
}

export interface ApiImportOptions {
  client: XApiClient;
  storage: XRayStorage;
  source: ApiListSource;
  ownerUserId: string;
  startToken?: string;
  signal?: AbortSignal;
  onProgress?: (snapshot: ApiImportProgress) => void;
  now?: () => Date;
}

export interface ApiImportResult {
  runId: number;
  totalFetched: number;
  finished: boolean;
  lastPaginationToken?: string;
}

async function buildMergedSnapshots(
  storage: XRayStorage,
  users: XApiUser[],
  source: ApiListSource,
  capturedAt: Date,
): Promise<XAccountSnapshot[]> {
  const result = await Promise.all(
    users.map(async (user) => {
      const fresh = xApiUserToSnapshot(user, { list: source, capturedAt });
      const existing = await storage.accounts.get(user.id);
      return mergeSnapshotRelationship(fresh, existing);
    }),
  );
  return result;
}

export async function runApiImport(opts: ApiImportOptions): Promise<ApiImportResult> {
  const now = opts.now ?? ((): Date => new Date());
  const runId = await opts.storage.imports.start('api', now());
  await opts.storage.audit.log({
    type: 'import_started',
    occurredAt: now().toISOString(),
    payload: { runId, mode: 'api', source: opts.source },
  });

  let nextToken = opts.startToken;
  let totalFetched = 0;

  try {
    while (true) {
      if (opts.signal?.aborted) {
        const message =
          nextToken !== undefined ? `aborted at token=${nextToken}` : 'aborted before first page';
        await opts.storage.imports.fail(runId, message, now());
        await opts.storage.audit.log({
          type: 'import_failed',
          occurredAt: now().toISOString(),
          payload: {
            runId,
            reason: 'aborted',
            totalFetched,
            lastPaginationToken: nextToken,
            source: opts.source,
          },
        });
        return {
          runId,
          totalFetched,
          finished: false,
          ...(nextToken !== undefined ? { lastPaginationToken: nextToken } : {}),
        };
      }

      const result =
        opts.source === 'followers'
          ? await opts.client.getFollowers(opts.ownerUserId, nextToken)
          : await opts.client.getFollowing(opts.ownerUserId, nextToken);

      const capturedAt = now();
      const merged = await buildMergedSnapshots(opts.storage, result.data, opts.source, capturedAt);
      if (merged.length > 0) {
        await opts.storage.accounts.upsertMany(merged);
      }
      totalFetched += merged.length;
      nextToken = result.paginationToken;

      opts.onProgress?.({
        source: opts.source,
        fetchedCount: totalFetched,
        ...(nextToken !== undefined ? { paginationToken: nextToken } : {}),
        rateLimit: result.rateLimit,
      });

      if (nextToken === undefined) {
        await opts.storage.imports.complete(runId, totalFetched, now());
        await opts.storage.audit.log({
          type: 'import_completed',
          occurredAt: now().toISOString(),
          payload: { runId, mode: 'api', source: opts.source, count: totalFetched },
        });
        return { runId, totalFetched, finished: true };
      }
    }
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : 'unknown api error';
    const safeMsg = scrubSecrets(rawMsg);
    await opts.storage.imports.fail(runId, safeMsg, now());
    await opts.storage.audit.log({
      type: 'import_failed',
      occurredAt: now().toISOString(),
      payload: {
        runId,
        error: safeMsg,
        totalFetched,
        lastPaginationToken: nextToken,
        source: opts.source,
      },
    });
    throw err;
  }
}
