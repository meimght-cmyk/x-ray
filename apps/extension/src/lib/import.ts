import { z } from 'zod';

import type { XAccountSnapshot } from '@xray/scoring';
import type { ImportSource, XRayStorage } from '@xray/storage';

export class ImportValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ImportValidationError';
  }
}

/**
 * Parse one of the X data archive files (follower.js, following.js, etc.)
 * and return XAccountSnapshot[]. The archive only includes account IDs,
 * so snapshots are sparse — username/profile data are unknown.
 *
 * The archive file format is JS, not JSON:
 *   window.YTD.follower.part0 = [
 *     { "follower": { "accountId": "1234", "userLink": "..." } },
 *     ...
 *   ]
 */
export function parseXArchiveFile(
  raw: string,
  options: { now?: Date } = {},
): XAccountSnapshot[] {
  const eqIndex = raw.indexOf('=');
  if (eqIndex === -1) {
    throw new ImportValidationError('Not an X archive file: no `=` found.');
  }
  const header = raw.slice(0, eqIndex);
  const wrapperMatch = /window\.YTD\.(follower|following)\.part\d+/.exec(header);
  if (!wrapperMatch) {
    throw new ImportValidationError(
      'Not a recognised X archive file. Expected the prefix window.YTD.follower.partN or window.YTD.following.partN.',
    );
  }
  const list = wrapperMatch[1] === 'follower' ? 'follower' : 'following';
  const jsonText = raw.slice(eqIndex + 1).trim().replace(/;$/, '');

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch (err) {
    const detail = err instanceof Error ? err.message : 'unknown parse error';
    throw new ImportValidationError(`Archive JSON parse failed: ${detail}`);
  }
  if (!Array.isArray(parsed)) {
    throw new ImportValidationError('Archive payload was not an array.');
  }

  const capturedAt = (options.now ?? new Date()).toISOString();
  const snapshots: XAccountSnapshot[] = [];
  for (const entry of parsed) {
    if (typeof entry !== 'object' || entry === null) continue;
    const wrapper = entry as Record<string, unknown>;
    const inner = wrapper[list];
    if (typeof inner !== 'object' || inner === null) continue;
    const innerObj = inner as Record<string, unknown>;
    const accountId = innerObj['accountId'];
    if (typeof accountId !== 'string' || accountId.length === 0) continue;

    snapshots.push({
      id: accountId,
      username: accountId,
      relationship: list === 'follower' ? { followsMe: true } : { followedByMe: true },
      source: 'csv',
      capturedAt,
    });
  }
  return snapshots;
}

const RelationshipSchema = z.object({
  followsMe: z.boolean().optional(),
  followedByMe: z.boolean().optional(),
  mutual: z.boolean().optional(),
});

const SourceSchema = z.enum(['api', 'dom', 'csv', 'manual']);

const XAccountSnapshotSchema = z.object({
  id: z.string().min(1),
  username: z.string().min(1),
  displayName: z.string().optional(),
  bio: z.string().optional(),
  location: z.string().optional(),
  profileImageUrl: z.string().optional(),
  createdAt: z.string().optional(),
  followersCount: z.number().int().nonnegative().optional(),
  followingCount: z.number().int().nonnegative().optional(),
  postCount: z.number().int().nonnegative().optional(),
  listedCount: z.number().int().nonnegative().optional(),
  likeCount: z.number().int().nonnegative().optional(),
  verified: z.boolean().optional(),
  protected: z.boolean().optional(),
  relationship: RelationshipSchema,
  source: SourceSchema,
  capturedAt: z.string().min(1),
});

const XAccountArraySchema = z.array(XAccountSnapshotSchema);

function stripUndefined<T extends object>(obj: T): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) out[k] = v;
  }
  return out as T;
}

function normalizeAccount(parsed: z.infer<typeof XAccountSnapshotSchema>): XAccountSnapshot {
  return {
    ...stripUndefined(parsed),
    relationship: stripUndefined(parsed.relationship),
  } as XAccountSnapshot;
}

export function parseAccountsJson(raw: string): XAccountSnapshot[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    const detail = err instanceof Error ? err.message : 'unknown parse error';
    throw new ImportValidationError(`JSON parse failed: ${detail}`);
  }
  if (!Array.isArray(parsed)) {
    throw new ImportValidationError('Expected an array at the top level.');
  }
  const result = XAccountArraySchema.safeParse(parsed);
  if (!result.success) {
    const issues = result.error.issues
      .slice(0, 3)
      .map((i) => {
        const path = i.path.length > 0 ? i.path.join('.') : '<root>';
        return `${path}: ${i.message}`;
      })
      .join('; ');
    throw new ImportValidationError(`validation failed — ${issues}`);
  }
  return result.data.map(normalizeAccount);
}

export interface ImportResult {
  runId: number;
  count: number;
}

export async function importAccounts(
  storage: XRayStorage,
  accounts: XAccountSnapshot[],
  source: ImportSource,
  now: Date = new Date(),
): Promise<ImportResult> {
  const runId = await storage.imports.start(source, now);
  await storage.audit.log({
    type: 'import_started',
    occurredAt: now.toISOString(),
    payload: { runId, source, count: accounts.length },
  });
  try {
    await storage.accounts.upsertMany(accounts);
    await storage.imports.complete(runId, accounts.length, now);
    await storage.audit.log({
      type: 'import_completed',
      occurredAt: now.toISOString(),
      payload: { runId, source, count: accounts.length },
    });
    return { runId, count: accounts.length };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'unknown import error';
    await storage.imports.fail(runId, msg, now);
    await storage.audit.log({
      type: 'import_failed',
      occurredAt: now.toISOString(),
      payload: { runId, source, error: msg },
    });
    throw err;
  }
}
