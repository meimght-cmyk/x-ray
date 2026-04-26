import type { XRayStorage } from '@xray/storage';
import { XApiError, type RateLimitInfo, type XApiClient } from '@xray/x-api';

import { scrubSecrets } from './sanitize.js';

export type ActionType = 'unfollow';
export type ActionStatus = 'queued' | 'in_progress' | 'completed' | 'failed' | 'skipped';

export interface QueuedAction {
  id: string;
  type: ActionType;
  targetUserId: string;
  targetUsername: string;
  status: ActionStatus;
  attempts: number;
  errorMessage?: string;
  enqueuedAt: string;
  startedAt?: string;
  finishedAt?: string;
}

export interface ActionRunSnapshot {
  queue: QueuedAction[];
  paused: boolean;
  pauseUntil?: Date;
  rateLimit?: RateLimitInfo;
}

export interface ActionRunResult {
  queue: QueuedAction[];
  total: number;
  completed: number;
  failed: number;
  skipped: number;
  cancelled: boolean;
  haltReason?: 'auth' | 'cancelled' | 'completed';
}

export interface ActionQueueOptions {
  client: XApiClient;
  storage: XRayStorage;
  ownerUserId: string;
  actions: QueuedAction[];
  signal?: AbortSignal;
  onProgress?: (snapshot: ActionRunSnapshot) => void;
  delayBetweenMs?: number;
  sleep?: (ms: number) => Promise<void>;
  now?: () => Date;
}

const DEFAULT_DELAY_MS = 3000;

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function cloneQueue(queue: QueuedAction[]): QueuedAction[] {
  return queue.map((a) => ({ ...a }));
}

export async function runActionQueue(opts: ActionQueueOptions): Promise<ActionRunResult> {
  const queue = cloneQueue(opts.actions);
  const sleep = opts.sleep ?? defaultSleep;
  const now = opts.now ?? ((): Date => new Date());
  const delayBetween = opts.delayBetweenMs ?? DEFAULT_DELAY_MS;
  const signal = opts.signal;

  const emit = (paused = false, pauseUntil?: Date, rateLimit?: RateLimitInfo): void => {
    opts.onProgress?.({
      queue: cloneQueue(queue),
      paused,
      ...(pauseUntil !== undefined ? { pauseUntil } : {}),
      ...(rateLimit !== undefined ? { rateLimit } : {}),
    });
  };

  await opts.storage.audit.log({
    type: 'action_queue_started',
    occurredAt: now().toISOString(),
    payload: { total: queue.length, actionTypes: ['unfollow'] },
  });

  let i = 0;
  while (i < queue.length) {
    const action = queue[i];
    if (action === undefined) break;

    if (signal?.aborted) {
      for (let j = i; j < queue.length; j += 1) {
        const a = queue[j];
        if (a !== undefined && a.status === 'queued') {
          a.status = 'skipped';
          a.errorMessage = 'cancelled by user';
        }
      }
      emit();
      await opts.storage.audit.log({
        type: 'action_queue_halted',
        occurredAt: now().toISOString(),
        payload: { reason: 'cancelled', completedSoFar: i },
      });
      return summarize(queue, true, 'cancelled');
    }

    action.status = 'in_progress';
    action.startedAt = now().toISOString();
    action.attempts += 1;
    emit();

    await opts.storage.audit.log({
      type: 'action_attempted',
      userId: action.targetUserId,
      occurredAt: now().toISOString(),
      payload: { actionId: action.id, type: action.type, attempt: action.attempts },
    });

    try {
      if (action.type === 'unfollow') {
        const result = await opts.client.unfollow(opts.ownerUserId, action.targetUserId);
        action.status = 'completed';
        action.finishedAt = now().toISOString();
        emit(false, undefined, result.rateLimit);
        await opts.storage.audit.log({
          type: 'action_completed',
          userId: action.targetUserId,
          occurredAt: now().toISOString(),
          payload: { actionId: action.id, type: 'unfollow' },
        });
      }

      i += 1;
      if (i < queue.length && delayBetween > 0) {
        await sleep(delayBetween);
      }
    } catch (err) {
      const isApiError = err instanceof XApiError;

      if (isApiError && (err.status === 401 || err.status === 403)) {
        action.status = 'failed';
        action.errorMessage = scrubSecrets(err.message);
        action.finishedAt = now().toISOString();
        for (let j = i + 1; j < queue.length; j += 1) {
          const a = queue[j];
          if (a !== undefined && a.status === 'queued') {
            a.status = 'skipped';
            a.errorMessage = `halted on auth error ${err.status}`;
          }
        }
        emit();
        await opts.storage.audit.log({
          type: 'action_failed',
          userId: action.targetUserId,
          occurredAt: now().toISOString(),
          payload: { actionId: action.id, status: err.status, reason: 'auth_halt' },
        });
        await opts.storage.audit.log({
          type: 'action_queue_halted',
          occurredAt: now().toISOString(),
          payload: { reason: 'auth', authStatus: err.status, completedSoFar: i },
        });
        return summarize(queue, false, 'auth');
      }

      if (isApiError && err.status === 429) {
        const resetAt = err.rateLimit?.resetAt;
        const waitMs = resetAt !== undefined ? Math.max(0, resetAt.getTime() - now().getTime()) : 60_000;
        action.status = 'queued';
        delete action.startedAt;
        emit(true, resetAt, err.rateLimit);
        if (signal?.aborted) {
          for (let j = i; j < queue.length; j += 1) {
            const a = queue[j];
            if (a !== undefined && a.status === 'queued') {
              a.status = 'skipped';
              a.errorMessage = 'cancelled while paused';
            }
          }
          emit();
          return summarize(queue, true, 'cancelled');
        }
        await sleep(waitMs);
        // Loop continues — same `i`, action retried.
        continue;
      }

      // All other errors: mark this action failed, continue.
      const rawMessage = err instanceof Error ? err.message : 'unknown error';
      const message = scrubSecrets(rawMessage);
      action.status = 'failed';
      action.errorMessage = message;
      action.finishedAt = now().toISOString();
      emit();
      await opts.storage.audit.log({
        type: 'action_failed',
        userId: action.targetUserId,
        occurredAt: now().toISOString(),
        payload: {
          actionId: action.id,
          ...(isApiError ? { status: err.status } : {}),
          message,
        },
      });
      i += 1;
      if (i < queue.length && delayBetween > 0) {
        await sleep(delayBetween);
      }
    }
  }

  await opts.storage.audit.log({
    type: 'action_queue_finished',
    occurredAt: now().toISOString(),
    payload: {
      total: queue.length,
      completed: queue.filter((a) => a.status === 'completed').length,
      failed: queue.filter((a) => a.status === 'failed').length,
    },
  });

  return summarize(queue, false, 'completed');
}

function summarize(
  queue: QueuedAction[],
  cancelled: boolean,
  haltReason: 'auth' | 'cancelled' | 'completed',
): ActionRunResult {
  return {
    queue,
    total: queue.length,
    completed: queue.filter((a) => a.status === 'completed').length,
    failed: queue.filter((a) => a.status === 'failed').length,
    skipped: queue.filter((a) => a.status === 'skipped').length,
    cancelled,
    haltReason,
  };
}

export function buildUnfollowAction(input: {
  targetUserId: string;
  targetUsername: string;
  now?: Date;
}): QueuedAction {
  return {
    id: `unfollow-${input.targetUserId}-${(input.now ?? new Date()).getTime()}`,
    type: 'unfollow',
    targetUserId: input.targetUserId,
    targetUsername: input.targetUsername,
    status: 'queued',
    attempts: 0,
    enqueuedAt: (input.now ?? new Date()).toISOString(),
  };
}
