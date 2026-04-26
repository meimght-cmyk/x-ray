import type { ReactElement } from 'react';

import type { RateLimitInfo } from '@xray/x-api';

import type { ApiListSource } from '../lib/api-mapping.js';

export interface ApiImportState {
  source: ApiListSource;
  status: 'running' | 'paused' | 'completed' | 'failed';
  fetchedCount: number;
  rateLimit: RateLimitInfo;
  lastPaginationToken?: string;
  errorMessage?: string;
}

interface ApiImportPanelProps {
  enabled: boolean;
  apiImport: ApiImportState | null;
  onStart: (source: ApiListSource) => void;
  onPause: () => void;
  onResume: () => void;
  onDismiss: () => void;
}

function formatReset(date: Date | undefined, now: Date = new Date()): string | null {
  if (date === undefined) return null;
  const ms = date.getTime() - now.getTime();
  const sec = Math.round(ms / 1000);
  if (sec <= 0) return 'now';
  if (sec < 60) return `in ${sec}s`;
  return `in ${Math.round(sec / 60)}m`;
}

export function ApiImportPanel(props: ApiImportPanelProps): ReactElement {
  if (!props.enabled) {
    return (
      <div className="api-import-panel disabled">
        Connect an X API token above to import directly.
      </div>
    );
  }

  const apiImport = props.apiImport;
  const isRunning = apiImport?.status === 'running';
  const isPaused = apiImport?.status === 'paused';

  return (
    <div className="api-import-panel">
      <div className="api-import-controls">
        <button
          type="button"
          className="btn"
          disabled={isRunning}
          onClick={() => props.onStart('followers')}
        >
          Fetch my followers
        </button>
        <button
          type="button"
          className="btn"
          disabled={isRunning}
          onClick={() => props.onStart('following')}
        >
          Fetch my following
        </button>
        {isRunning ? (
          <button type="button" className="btn btn-ghost" onClick={props.onPause}>
            Pause
          </button>
        ) : null}
        {isPaused ? (
          <button type="button" className="btn" onClick={props.onResume}>
            Resume
          </button>
        ) : null}
        {apiImport !== null && !isRunning ? (
          <button type="button" className="btn btn-ghost" onClick={props.onDismiss}>
            Dismiss
          </button>
        ) : null}
      </div>

      {apiImport !== null ? (
        <div className="api-import-status">
          <div className="api-import-row">
            <span>
              <strong>{apiImport.source}</strong>
              {' · '}
              {apiImport.fetchedCount.toLocaleString()} fetched
              {' · '}
              <span className={`api-import-status-badge api-import-status-${apiImport.status}`}>
                {apiImport.status}
              </span>
            </span>
            {apiImport.rateLimit.remaining !== undefined ? (
              <span className="api-import-rate">
                rate: {apiImport.rateLimit.remaining}
                {apiImport.rateLimit.limit !== undefined
                  ? ` / ${apiImport.rateLimit.limit}`
                  : ''}{' '}
                left
                {(() => {
                  const reset = formatReset(apiImport.rateLimit.resetAt);
                  return reset !== null ? ` · resets ${reset}` : '';
                })()}
              </span>
            ) : null}
          </div>
          {isPaused ? (
            <div className="api-import-info">
              Paused. {apiImport.fetchedCount.toLocaleString()} accounts already saved locally.
              Click Resume to continue from the next page.
            </div>
          ) : null}
          {apiImport.status === 'failed' && apiImport.errorMessage !== undefined ? (
            <div className="api-import-error">{apiImport.errorMessage}</div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
