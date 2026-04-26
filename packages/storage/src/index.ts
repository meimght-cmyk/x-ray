import { openDB, type DBSchema, type IDBPDatabase } from 'idb';

import type { BotScore, ReviewDecision, XAccountSnapshot } from '@xray/scoring';

export const STORAGE_SCHEMA_VERSION = 1;
const DEFAULT_DB_NAME = 'xray';

export type AuditEventType =
  | 'decision_set'
  | 'decision_cleared'
  | 'import_started'
  | 'import_completed'
  | 'import_failed'
  | 'rescore'
  | 'csv_export'
  | 'storage_reset'
  | 'action_queue_started'
  | 'action_attempted'
  | 'action_completed'
  | 'action_failed'
  | 'action_queue_finished'
  | 'action_queue_halted';

export interface AuditEvent {
  id?: number;
  type: AuditEventType;
  userId?: string;
  payload?: Record<string, unknown>;
  occurredAt: string;
}

export type ImportSource = 'fixture' | 'csv' | 'json' | 'api';
export type ImportStatus = 'started' | 'completed' | 'failed';

export interface ImportRun {
  id?: number;
  source: ImportSource;
  status: ImportStatus;
  startedAt: string;
  finishedAt?: string;
  accountCount?: number;
  errorMessage?: string;
}

interface XRaySchema extends DBSchema {
  accountSnapshots: {
    key: string;
    value: XAccountSnapshot;
    indexes: {
      'by-username': string;
      'by-source': string;
      'by-capturedAt': string;
    };
  };
  botScores: {
    key: string;
    value: BotScore;
    indexes: {
      'by-modelVersion': string;
      'by-label': string;
      'by-score': number;
    };
  };
  reviewDecisions: {
    key: string;
    value: ReviewDecision;
    indexes: {
      'by-decision': string;
      'by-updatedAt': string;
    };
  };
  auditEvents: {
    key: number;
    value: AuditEvent;
    indexes: {
      'by-userId': string;
      'by-type': string;
      'by-occurredAt': string;
    };
  };
  importRuns: {
    key: number;
    value: ImportRun;
    indexes: {
      'by-startedAt': string;
      'by-status': string;
    };
  };
}

type XRayDb = IDBPDatabase<XRaySchema>;

export interface AccountStore {
  upsert(account: XAccountSnapshot): Promise<void>;
  upsertMany(accounts: XAccountSnapshot[]): Promise<void>;
  get(id: string): Promise<XAccountSnapshot | undefined>;
  list(): Promise<XAccountSnapshot[]>;
  count(): Promise<number>;
  delete(id: string): Promise<void>;
  clear(): Promise<void>;
}

export interface ScoreStore {
  put(score: BotScore): Promise<void>;
  putMany(scores: BotScore[]): Promise<void>;
  get(userId: string): Promise<BotScore | undefined>;
  list(): Promise<BotScore[]>;
  listByModelVersion(modelVersion: string): Promise<BotScore[]>;
  deleteOtherThanVersion(modelVersion: string): Promise<number>;
  delete(userId: string): Promise<void>;
  clear(): Promise<void>;
}

export interface DecisionStore {
  put(decision: ReviewDecision): Promise<void>;
  get(userId: string): Promise<ReviewDecision | undefined>;
  list(): Promise<ReviewDecision[]>;
  listByDecision(decision: ReviewDecision['decision']): Promise<ReviewDecision[]>;
  delete(userId: string): Promise<void>;
  clear(): Promise<void>;
}

export interface AuditStore {
  log(event: Omit<AuditEvent, 'id'>): Promise<number>;
  list(options?: { limit?: number }): Promise<AuditEvent[]>;
  clear(): Promise<void>;
}

export interface ImportStore {
  start(source: ImportSource, now?: Date): Promise<number>;
  complete(id: number, accountCount: number, now?: Date): Promise<void>;
  fail(id: number, errorMessage: string, now?: Date): Promise<void>;
  get(id: number): Promise<ImportRun | undefined>;
  list(options?: { limit?: number }): Promise<ImportRun[]>;
  clear(): Promise<void>;
}

export interface XRayStorage {
  readonly accounts: AccountStore;
  readonly scores: ScoreStore;
  readonly decisions: DecisionStore;
  readonly audit: AuditStore;
  readonly imports: ImportStore;
  reset(): Promise<void>;
  close(): void;
  readonly name: string;
}

export interface OpenStorageOptions {
  name?: string;
}

export async function openXRayStorage(
  options: OpenStorageOptions = {},
): Promise<XRayStorage> {
  const name = options.name ?? DEFAULT_DB_NAME;
  const db = await openDB<XRaySchema>(name, STORAGE_SCHEMA_VERSION, {
    upgrade(database, oldVersion) {
      if (oldVersion < 1) {
        const accountStore = database.createObjectStore('accountSnapshots', { keyPath: 'id' });
        accountStore.createIndex('by-username', 'username');
        accountStore.createIndex('by-source', 'source');
        accountStore.createIndex('by-capturedAt', 'capturedAt');

        const scoreStore = database.createObjectStore('botScores', { keyPath: 'userId' });
        scoreStore.createIndex('by-modelVersion', 'modelVersion');
        scoreStore.createIndex('by-label', 'label');
        scoreStore.createIndex('by-score', 'score');

        const decisionStore = database.createObjectStore('reviewDecisions', { keyPath: 'userId' });
        decisionStore.createIndex('by-decision', 'decision');
        decisionStore.createIndex('by-updatedAt', 'updatedAt');

        const auditStore = database.createObjectStore('auditEvents', {
          keyPath: 'id',
          autoIncrement: true,
        });
        auditStore.createIndex('by-userId', 'userId');
        auditStore.createIndex('by-type', 'type');
        auditStore.createIndex('by-occurredAt', 'occurredAt');

        const importStore = database.createObjectStore('importRuns', {
          keyPath: 'id',
          autoIncrement: true,
        });
        importStore.createIndex('by-startedAt', 'startedAt');
        importStore.createIndex('by-status', 'status');
      }
      // Future migrations: if (oldVersion < 2) { ... }
    },
  });

  return makeStorage(db, name);
}

function makeStorage(db: XRayDb, name: string): XRayStorage {
  const accounts: AccountStore = {
    async upsert(account) {
      await db.put('accountSnapshots', account);
    },
    async upsertMany(list) {
      const tx = db.transaction('accountSnapshots', 'readwrite');
      for (const account of list) {
        await tx.store.put(account);
      }
      await tx.done;
    },
    async get(id) {
      return db.get('accountSnapshots', id);
    },
    async list() {
      return db.getAll('accountSnapshots');
    },
    async count() {
      return db.count('accountSnapshots');
    },
    async delete(id) {
      await db.delete('accountSnapshots', id);
    },
    async clear() {
      await db.clear('accountSnapshots');
    },
  };

  const scores: ScoreStore = {
    async put(score) {
      await db.put('botScores', score);
    },
    async putMany(list) {
      const tx = db.transaction('botScores', 'readwrite');
      for (const score of list) {
        await tx.store.put(score);
      }
      await tx.done;
    },
    async get(userId) {
      return db.get('botScores', userId);
    },
    async list() {
      return db.getAll('botScores');
    },
    async listByModelVersion(modelVersion) {
      return db.getAllFromIndex('botScores', 'by-modelVersion', modelVersion);
    },
    async deleteOtherThanVersion(modelVersion) {
      const tx = db.transaction('botScores', 'readwrite');
      let deleted = 0;
      let cursor = await tx.store.openCursor();
      while (cursor !== null) {
        if (cursor.value.modelVersion !== modelVersion) {
          await cursor.delete();
          deleted += 1;
        }
        cursor = await cursor.continue();
      }
      await tx.done;
      return deleted;
    },
    async delete(userId) {
      await db.delete('botScores', userId);
    },
    async clear() {
      await db.clear('botScores');
    },
  };

  const decisions: DecisionStore = {
    async put(decision) {
      await db.put('reviewDecisions', decision);
    },
    async get(userId) {
      return db.get('reviewDecisions', userId);
    },
    async list() {
      return db.getAll('reviewDecisions');
    },
    async listByDecision(decision) {
      return db.getAllFromIndex('reviewDecisions', 'by-decision', decision);
    },
    async delete(userId) {
      await db.delete('reviewDecisions', userId);
    },
    async clear() {
      await db.clear('reviewDecisions');
    },
  };

  const audit: AuditStore = {
    async log(event) {
      const id = await db.add('auditEvents', event);
      return id;
    },
    async list(options) {
      const all = await db.getAllFromIndex('auditEvents', 'by-occurredAt');
      all.reverse();
      const limit = options?.limit;
      return limit !== undefined ? all.slice(0, limit) : all;
    },
    async clear() {
      await db.clear('auditEvents');
    },
  };

  const imports: ImportStore = {
    async start(source, now = new Date()) {
      const startedAt = now.toISOString();
      return db.add('importRuns', { source, status: 'started', startedAt });
    },
    async complete(id, accountCount, now = new Date()) {
      const existing = await db.get('importRuns', id);
      if (existing === undefined) return;
      const updated: ImportRun = {
        ...existing,
        status: 'completed',
        finishedAt: now.toISOString(),
        accountCount,
      };
      await db.put('importRuns', updated);
    },
    async fail(id, errorMessage, now = new Date()) {
      const existing = await db.get('importRuns', id);
      if (existing === undefined) return;
      const updated: ImportRun = {
        ...existing,
        status: 'failed',
        finishedAt: now.toISOString(),
        errorMessage,
      };
      await db.put('importRuns', updated);
    },
    async get(id) {
      return db.get('importRuns', id);
    },
    async list(options) {
      const all = await db.getAllFromIndex('importRuns', 'by-startedAt');
      all.reverse();
      const limit = options?.limit;
      return limit !== undefined ? all.slice(0, limit) : all;
    },
    async clear() {
      await db.clear('importRuns');
    },
  };

  return {
    accounts,
    scores,
    decisions,
    audit,
    imports,
    name,
    async reset() {
      const tx = db.transaction(
        ['accountSnapshots', 'botScores', 'reviewDecisions', 'auditEvents', 'importRuns'],
        'readwrite',
      );
      await Promise.all([
        tx.objectStore('accountSnapshots').clear(),
        tx.objectStore('botScores').clear(),
        tx.objectStore('reviewDecisions').clear(),
        tx.objectStore('auditEvents').clear(),
        tx.objectStore('importRuns').clear(),
      ]);
      await tx.done;
    },
    close() {
      db.close();
    },
  };
}
