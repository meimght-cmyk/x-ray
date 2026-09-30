import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactElement } from 'react';

import {
  scoreAccount,
  type BotScore,
  type ReviewDecision,
  type ReviewDecisionLabel,
  type XAccountSnapshot,
} from '@xray/scoring';
import { openXRayStorage, type XRayStorage } from '@xray/storage';

import { AccountsTable } from './components/AccountsTable.js';
import {
  ActionPanel,
  type ActionRunState,
  type ReviewItem,
} from './components/ActionPanel.js';
import {
  ApiImportPanel,
  type ApiImportState,
} from './components/ApiImportPanel.js';
import { ConnectionPanel } from './components/ConnectionPanel.js';
import { Dashboard } from './components/Dashboard.js';
import { Importer } from './components/Importer.js';
import { Toolbar } from './components/Toolbar.js';
import { computeAccountStats } from './lib/account-stats.js';
import {
  buildUnfollowAction,
  runActionQueue,
  type ActionRunResult,
  type QueuedAction,
} from './lib/action-queue.js';
import { runApiImport } from './lib/api-import.js';
import type { ApiListSource } from './lib/api-mapping.js';
import { downloadCsv, rowsToCsv } from './lib/csv.js';
import {
  defaultFeatureFlags,
  loadFeatureFlags,
  saveFeatureFlags,
  type FeatureFlags,
} from './lib/feature-flags.js';
import {
  importAccounts,
  ImportValidationError,
  parseAccountsJson,
  parseXArchiveFile,
} from './lib/import.js';
import { refreshFromStorage } from './lib/scoring-pipeline.js';
import { createLocalStorageTokenStore } from './lib/secrets.js';
import { useApiConnection } from './lib/use-api-connection.js';
import type { AppStatus, FilterMode, ScoredRow } from './types.js';

import sampleFollowersJson from '../../../fixtures/followers.sample.json';
import sampleFollowingJson from '../../../fixtures/following.sample.json';

const SAMPLE_ACCOUNTS = [...sampleFollowersJson, ...sampleFollowingJson] as XAccountSnapshot[];

function filterRow(row: ScoredRow, filter: FilterMode): boolean {
  switch (filter) {
    case 'all':
      return true;
    case 'likely_bot':
    case 'review':
    case 'likely_real':
      return row.score.label === filter;
    case 'mutual':
      return row.account.relationship.mutual === true;
    case 'non_mutual':
      return row.account.relationship.mutual !== true;
    case 'trusted':
      return row.decision.decision === 'trusted';
    case 'marked_bot':
      return row.decision.decision === 'bot';
    case 'unfollowed':
      return row.decision.decision === 'unfollowed';
    case 'needs_action':
      // Followed accounts flagged as bot or review, not yet handled.
      return (
        row.account.relationship.followedByMe === true &&
        (row.score.label === 'likely_bot' || row.score.label === 'review') &&
        row.decision.decision !== 'unfollowed' &&
        row.decision.decision !== 'never_remove' &&
        row.decision.decision !== 'trusted'
      );
  }
}

// Mei Terminal experiment quest. Visitors who arrive from meiterminal.io's
// Experimentation Zone (?from=meiterminal) get a link back to claim Embers once
// they have scored accounts. Only this flag is stored; no audit data leaves
// the browser.
const MEI_FLAG = 'xray:from-meiterminal';
const MEI_CLAIM_URL = 'https://meiterminal.io/experiments?claim=xray_audit';

function readMeiFlag(): boolean {
  try {
    if (new URLSearchParams(window.location.search).get('from') === 'meiterminal') {
      sessionStorage.setItem(MEI_FLAG, '1');
      return true;
    }
    return sessionStorage.getItem(MEI_FLAG) === '1';
  } catch {
    return false;
  }
}

function defaultDecision(userId: string, now: Date): ReviewDecision {
  return { userId, decision: 'unknown', updatedAt: now.toISOString() };
}

export function App(): ReactElement {
  const [storage, setStorage] = useState<XRayStorage | null>(null);
  const [fromMei] = useState(readMeiFlag);
  const [status, setStatus] = useState<AppStatus>('init');
  const [openError, setOpenError] = useState<string | undefined>(undefined);

  const [accounts, setAccounts] = useState<XAccountSnapshot[]>([]);
  const [scores, setScores] = useState<Map<string, BotScore>>(new Map());
  const [decisions, setDecisions] = useState<Map<string, ReviewDecision>>(new Map());

  const [filter, setFilter] = useState<FilterMode>('all');
  const [search, setSearch] = useState('');

  const [busy, setBusy] = useState(false);
  const [importMessage, setImportMessage] = useState<string | undefined>(undefined);
  const [importError, setImportError] = useState<string | undefined>(undefined);

  const tokenStore = useMemo(
    () =>
      typeof window !== 'undefined'
        ? createLocalStorageTokenStore(window.localStorage)
        : createLocalStorageTokenStore({
            getItem: () => null,
            setItem: () => undefined,
            removeItem: () => undefined,
          }),
    [],
  );
  const connection = useApiConnection(tokenStore);

  const [apiImport, setApiImport] = useState<ApiImportState | null>(null);
  const apiImportAbortRef = useRef<AbortController | null>(null);

  const [flags, setFlags] = useState<FeatureFlags>(() =>
    typeof window !== 'undefined'
      ? loadFeatureFlags(window.localStorage)
      : defaultFeatureFlags(),
  );
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [actionRunState, setActionRunState] = useState<ActionRunState>('idle');
  const [actionQueue, setActionQueue] = useState<QueuedAction[] | null>(null);
  const [actionPaused, setActionPaused] = useState(false);
  const [actionResult, setActionResult] = useState<ActionRunResult | null>(null);
  const actionAbortRef = useRef<AbortController | null>(null);

  const refresh = useCallback(async (s: XRayStorage): Promise<void> => {
    const result = await refreshFromStorage(s, new Date());
    setAccounts(result.accounts);
    setScores(result.scores);
    setDecisions(result.decisions);
  }, []);

  useEffect(() => {
    let cancelled = false;
    let opened: XRayStorage | null = null;
    void (async () => {
      try {
        opened = await openXRayStorage();
        if (cancelled) {
          opened.close();
          return;
        }
        setStorage(opened);
        await refresh(opened);
        setStatus('ready');
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to open local storage.';
        setStatus('error');
        setOpenError(msg);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [refresh]);

  const scoredRows: ScoredRow[] = useMemo(() => {
    const now = new Date();
    return accounts.map((account) => {
      const decision = decisions.get(account.id) ?? defaultDecision(account.id, now);
      const score = scores.get(account.id) ?? scoreAccount(account, decision, { now });
      return { account, score, decision };
    });
  }, [accounts, scores, decisions]);

  const dashboardStats = useMemo(() => computeAccountStats(scoredRows), [scoredRows]);

  const visibleRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return scoredRows.filter((row) => {
      if (q.length > 0) {
        const hay = `${row.account.username} ${row.account.displayName ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return filterRow(row, filter);
    });
  }, [scoredRows, filter, search]);

  const reviewItems: ReviewItem[] = useMemo(() => {
    if (!flags.actionQueueEnabled) return [];
    const accountById = new Map(accounts.map((a) => [a.id, a]));
    const items: ReviewItem[] = [];
    for (const id of selectedIds) {
      const account = accountById.get(id);
      if (account && account.relationship.followedByMe === true) {
        items.push({ userId: id, username: account.username });
      }
    }
    return items;
  }, [selectedIds, accounts, flags.actionQueueEnabled]);

  const handleImportFile = useCallback(
    async (file: File): Promise<void> => {
      if (!storage) return;
      setBusy(true);
      setImportError(undefined);
      setImportMessage(undefined);
      try {
        const text = await file.text();
        const parsed = parseAccountsJson(text);
        const result = await importAccounts(storage, parsed, 'json');
        await refresh(storage);
        setImportMessage(
          `Imported ${result.count} account${result.count === 1 ? '' : 's'} from ${file.name}.`,
        );
      } catch (err) {
        const msg =
          err instanceof ImportValidationError
            ? err.message
            : err instanceof Error
              ? err.message
              : 'Import failed.';
        setImportError(msg);
      } finally {
        setBusy(false);
      }
    },
    [storage, refresh],
  );

  const handleImportArchive = useCallback(
    async (file: File): Promise<void> => {
      if (!storage) return;
      setBusy(true);
      setImportError(undefined);
      setImportMessage(undefined);
      try {
        const text = await file.text();
        const parsed = parseXArchiveFile(text);
        if (parsed.length === 0) {
          throw new ImportValidationError('Archive parsed but contained zero entries.');
        }
        const result = await importAccounts(storage, parsed, 'csv');
        await refresh(storage);
        setImportMessage(
          `Imported ${result.count} account${result.count === 1 ? '' : 's'} from ${file.name} (X archive).`,
        );
      } catch (err) {
        const msg =
          err instanceof ImportValidationError
            ? err.message
            : err instanceof Error
              ? err.message
              : 'Archive import failed.';
        setImportError(msg);
      } finally {
        setBusy(false);
      }
    },
    [storage, refresh],
  );

  const handleImportSamples = useCallback(async (): Promise<void> => {
    if (!storage) return;
    setBusy(true);
    setImportError(undefined);
    setImportMessage(undefined);
    try {
      const result = await importAccounts(storage, SAMPLE_ACCOUNTS, 'fixture');
      await refresh(storage);
      setImportMessage(`Loaded ${result.count} sample accounts.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Sample import failed.';
      setImportError(msg);
    } finally {
      setBusy(false);
    }
  }, [storage, refresh]);

  const handleClearAll = useCallback(async (): Promise<void> => {
    if (!storage) return;
    if (
      typeof window !== 'undefined' &&
      !window.confirm(
        'Clear ALL stored accounts, scores, decisions, and audit logs? This cannot be undone.',
      )
    ) {
      return;
    }
    setBusy(true);
    try {
      await storage.reset();
      await storage.audit.log({
        type: 'storage_reset',
        occurredAt: new Date().toISOString(),
      });
      await refresh(storage);
      setSelectedIds(new Set());
      setImportMessage('All local data cleared.');
      setImportError(undefined);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Reset failed.';
      setImportError(msg);
    } finally {
      setBusy(false);
    }
  }, [storage, refresh]);

  const handleDecide = useCallback(
    async (userId: string, label: ReviewDecisionLabel | 'clear'): Promise<void> => {
      if (!storage) return;
      const account = accounts.find((a) => a.id === userId);
      if (!account) return;
      const now = new Date();
      let nextDecision: ReviewDecision | undefined;

      if (label === 'clear') {
        await storage.decisions.delete(userId);
        await storage.audit.log({
          type: 'decision_cleared',
          userId,
          occurredAt: now.toISOString(),
        });
      } else {
        nextDecision = {
          userId,
          decision: label,
          updatedAt: now.toISOString(),
        };
        await storage.decisions.put(nextDecision);
        await storage.audit.log({
          type: 'decision_set',
          userId,
          payload: { decision: label },
          occurredAt: now.toISOString(),
        });
      }

      const newScore = scoreAccount(account, nextDecision, { now });
      await storage.scores.put(newScore);

      setDecisions((prev) => {
        const next = new Map(prev);
        if (nextDecision) next.set(userId, nextDecision);
        else next.delete(userId);
        return next;
      });
      setScores((prev) => {
        const next = new Map(prev);
        next.set(userId, newScore);
        return next;
      });
    },
    [storage, accounts],
  );

  const handleClearAllDecisions = useCallback(async (): Promise<void> => {
    if (!storage) return;
    if (
      typeof window !== 'undefined' &&
      !window.confirm('Clear all decisions? Accounts and scores will be kept.')
    ) {
      return;
    }
    setBusy(true);
    try {
      await storage.decisions.clear();
      await storage.audit.log({
        type: 'storage_reset',
        payload: { scope: 'decisions_only' },
        occurredAt: new Date().toISOString(),
      });
      await refresh(storage);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to clear decisions.';
      setImportError(msg);
    } finally {
      setBusy(false);
    }
  }, [storage, refresh]);

  const handleExport = useCallback((): void => {
    const csv = rowsToCsv(visibleRows);
    const filename = `xray-${new Date().toISOString().slice(0, 10)}.csv`;
    downloadCsv(csv, { filename });
    if (storage) {
      void storage.audit.log({
        type: 'csv_export',
        occurredAt: new Date().toISOString(),
        payload: { count: visibleRows.length },
      });
    }
  }, [visibleRows, storage]);

  const startApiImport = useCallback(
    async (source: ApiListSource, startToken?: string): Promise<void> => {
      if (!storage || !connection.client || !connection.meUser) return;

      const controller = new AbortController();
      apiImportAbortRef.current = controller;

      setApiImport({
        source,
        status: 'running',
        fetchedCount: 0,
        rateLimit: {},
        ...(startToken !== undefined ? { lastPaginationToken: startToken } : {}),
      });

      try {
        const result = await runApiImport({
          client: connection.client,
          storage,
          source,
          ownerUserId: connection.meUser.id,
          ...(startToken !== undefined ? { startToken } : {}),
          signal: controller.signal,
          onProgress: (p) =>
            setApiImport((prev) =>
              prev !== null
                ? {
                    ...prev,
                    fetchedCount: p.fetchedCount,
                    rateLimit: p.rateLimit,
                    ...(p.paginationToken !== undefined
                      ? { lastPaginationToken: p.paginationToken }
                      : {}),
                  }
                : prev,
            ),
        });

        setApiImport((prev) =>
          prev !== null
            ? {
                ...prev,
                status: result.finished ? 'completed' : 'paused',
                fetchedCount: result.totalFetched,
                ...(result.lastPaginationToken !== undefined
                  ? { lastPaginationToken: result.lastPaginationToken }
                  : {}),
              }
            : prev,
        );
        await refresh(storage);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'unknown api error';
        setApiImport((prev) =>
          prev !== null ? { ...prev, status: 'failed', errorMessage: msg } : prev,
        );
        await refresh(storage);
      } finally {
        apiImportAbortRef.current = null;
      }
    },
    [storage, connection.client, connection.meUser, refresh],
  );

  const pauseApiImport = useCallback((): void => {
    apiImportAbortRef.current?.abort();
  }, []);

  const resumeApiImport = useCallback((): void => {
    if (apiImport === null || apiImport.status !== 'paused') return;
    void startApiImport(apiImport.source, apiImport.lastPaginationToken);
  }, [apiImport, startApiImport]);

  const dismissApiImport = useCallback((): void => {
    setApiImport(null);
  }, []);

  const handleToggleSelected = useCallback((userId: string): void => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(userId)) next.delete(userId);
      else next.add(userId);
      return next;
    });
  }, []);

  const handleToggleSelectAllVisible = useCallback(
    (selectAll: boolean): void => {
      const visibleSelectableIds = visibleRows
        .filter((r) => r.account.relationship.followedByMe === true)
        .map((r) => r.account.id);
      setSelectedIds((prev) => {
        const next = new Set(prev);
        if (selectAll) {
          for (const id of visibleSelectableIds) next.add(id);
        } else {
          for (const id of visibleSelectableIds) next.delete(id);
        }
        return next;
      });
    },
    [visibleRows],
  );

  const handleToggleFeature = useCallback(
    (next: boolean): void => {
      const updated: FeatureFlags = { ...flags, actionQueueEnabled: next };
      setFlags(updated);
      if (typeof window !== 'undefined') saveFeatureFlags(updated, window.localStorage);
      if (!next) setSelectedIds(new Set());
    },
    [flags],
  );

  const handleOpenReview = useCallback((): void => {
    setActionRunState('review');
  }, []);

  const handleCancelReview = useCallback((): void => {
    setActionRunState('idle');
  }, []);

  const handleConfirmRun = useCallback(async (): Promise<void> => {
    if (!storage || !connection.client || !connection.meUser) return;
    if (reviewItems.length === 0) return;

    if (
      typeof window !== 'undefined' &&
      !window.confirm(
        `Final confirmation: unfollow ${reviewItems.length} account${reviewItems.length === 1 ? '' : 's'} via the X API?\n\nThis cannot be undone automatically. Each unfollow consumes API credits.`,
      )
    ) {
      return;
    }

    const initialQueue = reviewItems.map((item) =>
      buildUnfollowAction({ targetUserId: item.userId, targetUsername: item.username }),
    );
    const controller = new AbortController();
    actionAbortRef.current = controller;

    setActionQueue(initialQueue);
    setActionResult(null);
    setActionPaused(false);
    setActionRunState('running');

    try {
      const result = await runActionQueue({
        client: connection.client,
        storage,
        ownerUserId: connection.meUser.id,
        actions: initialQueue,
        signal: controller.signal,
        onProgress: (snap) => {
          setActionQueue(snap.queue);
          setActionPaused(snap.paused);
        },
      });
      setActionQueue(result.queue);
      setActionResult(result);
      setActionPaused(false);
      setActionRunState('done');

      // Drop completed unfollow targets from selection.
      setSelectedIds((prev) => {
        const next = new Set(prev);
        for (const a of result.queue) {
          if (a.status === 'completed') next.delete(a.targetUserId);
        }
        return next;
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'unknown error';
      setImportError(msg);
      setActionRunState('done');
    } finally {
      actionAbortRef.current = null;
    }
  }, [storage, connection.client, connection.meUser, reviewItems]);

  const handleCancelRun = useCallback((): void => {
    actionAbortRef.current?.abort();
  }, []);

  const handleDismissResult = useCallback((): void => {
    setActionRunState('idle');
    setActionQueue(null);
    setActionResult(null);
    setActionPaused(false);
  }, []);

  const apiEnabled =
    connection.client !== null && connection.meUser !== null && connection.meError === null;

  return (
    <main className="app">
      <header className="app-header">
        <h1>X-Ray</h1>
        <p className="app-subtitle">See through your X followers. All data stays in your browser.</p>
      </header>

      {fromMei && scores.size > 0 ? (
        <div className="mei-claim">
          <span>Audit done. You finished the X-Ray quest on Mei Terminal.</span>
          <a href={MEI_CLAIM_URL}>Claim 3 Embers →</a>
        </div>
      ) : null}

      {status === 'init' ? (
        <div className="empty-state">
          <p>Loading…</p>
        </div>
      ) : null}

      {status === 'error' ? (
        <div className="error-state">
          <p>
            <strong>Could not open local storage.</strong>
          </p>
          <pre>{openError ?? 'Unknown error'}</pre>
          <p>Make sure your browser supports IndexedDB and is not in private/incognito mode.</p>
        </div>
      ) : null}

      {status === 'ready' ? (
        <>
          <Importer
            onImportFile={handleImportFile}
            onImportArchive={handleImportArchive}
            onImportSamples={handleImportSamples}
            onClearAll={handleClearAll}
            busy={busy}
            message={importMessage}
            errorMessage={importError}
          />

          <details className="advanced-section">
            <summary>Advanced — X API integration (paid)</summary>
            <div className="advanced-section-content">
              <p className="advanced-help">
                The X API is the only path that lets X-Ray perform unfollows directly. It
                needs a paid X developer tier (Basic, ~$200/mo). Free users skip this section
                entirely and use the manual workflow.
              </p>

              <ConnectionPanel
                tokenRecord={connection.tokenRecord}
                meUser={connection.meUser}
                meError={connection.meError}
                verifying={connection.verifying}
                onConnect={connection.connect}
                onDisconnect={connection.disconnect}
              />

              <ApiImportPanel
                enabled={apiEnabled}
                apiImport={apiImport}
                onStart={(source) => void startApiImport(source)}
                onPause={pauseApiImport}
                onResume={resumeApiImport}
                onDismiss={dismissApiImport}
              />

              <ActionPanel
                flags={flags}
                apiConnected={apiEnabled}
                onToggleFeature={handleToggleFeature}
                runState={actionRunState}
                reviewItems={reviewItems}
                queue={actionQueue}
                lastResult={actionResult}
                paused={actionPaused}
                onOpenReview={handleOpenReview}
                onCancelReview={handleCancelReview}
                onConfirmRun={() => void handleConfirmRun()}
                onCancelRun={handleCancelRun}
                onDismiss={handleDismissResult}
              />
            </div>
          </details>

          {accounts.length === 0 ? (
            <div className="empty-state">
              <p>
                <strong>Three free ways to import your data:</strong>
              </p>
              <ol className="getting-started-list">
                <li>
                  <strong>X data archive (cleanest):</strong> request your archive at x.com →
                  Settings → "Download an archive of your data" (~24h wait), then drop the{' '}
                  <code>follower.js</code> or <code>following.js</code> file into{' '}
                  <strong>Import X archive (.js)…</strong>.
                </li>
                <li>
                  <strong>Browser capture (faster, ToS-gray):</strong> open your followers page on
                  x.com, paste <code>scripts/browser-capture.js</code> into DevTools console, drop
                  the downloaded JSON into <strong>Import JSON file…</strong>.
                </li>
                <li>
                  <strong>Try with samples:</strong> click <strong>Load samples</strong> to see
                  the workflow with 8 demo accounts.
                </li>
              </ol>
            </div>
          ) : (
            <>
              <Dashboard stats={dashboardStats} />

              <Toolbar
                filter={filter}
                onFilterChange={setFilter}
                search={search}
                onSearchChange={setSearch}
                onExport={handleExport}
                onClearAllDecisions={handleClearAllDecisions}
                visibleCount={visibleRows.length}
                totalCount={scoredRows.length}
              />
              <AccountsTable
                rows={visibleRows}
                showSelection={flags.actionQueueEnabled && apiEnabled}
                selectedIds={selectedIds}
                onToggleSelected={handleToggleSelected}
                onToggleSelectAllVisible={handleToggleSelectAllVisible}
                onDecide={handleDecide}
              />
            </>
          )}
        </>
      ) : null}
    </main>
  );
}
