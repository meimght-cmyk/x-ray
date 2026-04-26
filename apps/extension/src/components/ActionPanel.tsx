import type { ReactElement } from 'react';

import type { ActionRunResult, QueuedAction } from '../lib/action-queue.js';
import type { FeatureFlags } from '../lib/feature-flags.js';

export type ActionRunState = 'idle' | 'review' | 'running' | 'done';

export interface ReviewItem {
  userId: string;
  username: string;
}

interface ActionPanelProps {
  flags: FeatureFlags;
  apiConnected: boolean;
  onToggleFeature: (next: boolean) => void;
  runState: ActionRunState;
  reviewItems: ReviewItem[];
  queue: QueuedAction[] | null;
  lastResult: ActionRunResult | null;
  paused: boolean;
  onOpenReview: () => void;
  onCancelReview: () => void;
  onConfirmRun: () => void;
  onCancelRun: () => void;
  onDismiss: () => void;
}

const REVIEW_PREVIEW_LIMIT = 8;

export function ActionPanel(props: ActionPanelProps): ReactElement {
  return (
    <div className="action-panel">
      <header className="action-panel-header">
        <h3>Actions</h3>
        <label className="action-panel-toggle">
          <input
            type="checkbox"
            checked={props.flags.actionQueueEnabled}
            onChange={(e) => props.onToggleFeature(e.target.checked)}
          />
          Enable action queue (advanced)
        </label>
      </header>

      {!props.flags.actionQueueEnabled ? (
        <p className="action-panel-help">
          Disabled by default. When enabled, you can queue X API unfollows for accounts you
          follow. Every action requires explicit review and a final confirmation prompt. Block /
          unblock-style follower removal is not supported.
        </p>
      ) : !props.apiConnected ? (
        <p className="action-panel-help">
          Connect an X API token in the Connection panel above to use the action queue.
        </p>
      ) : props.runState === 'idle' ? (
        <ActionPanelIdle reviewCount={props.reviewItems.length} onOpenReview={props.onOpenReview} />
      ) : props.runState === 'review' ? (
        <ActionPanelReview
          items={props.reviewItems}
          onConfirm={props.onConfirmRun}
          onCancel={props.onCancelReview}
        />
      ) : props.runState === 'running' ? (
        <ActionPanelRunning
          queue={props.queue ?? []}
          paused={props.paused}
          onCancel={props.onCancelRun}
        />
      ) : (
        <ActionPanelDone
          result={props.lastResult}
          queue={props.queue ?? []}
          onDismiss={props.onDismiss}
        />
      )}
    </div>
  );
}

function ActionPanelIdle({
  reviewCount,
  onOpenReview,
}: {
  reviewCount: number;
  onOpenReview: () => void;
}): ReactElement {
  if (reviewCount === 0) {
    return (
      <p className="action-panel-help">
        Select accounts you follow using the checkboxes in the table, then return here to review
        and run an unfollow batch.
      </p>
    );
  }
  return (
    <div className="action-panel-row">
      <span>
        <strong>{reviewCount.toLocaleString()}</strong> selected for unfollow
      </span>
      <button type="button" className="btn" onClick={onOpenReview}>
        Review {reviewCount}
      </button>
    </div>
  );
}

function ActionPanelReview({
  items,
  onConfirm,
  onCancel,
}: {
  items: ReviewItem[];
  onConfirm: () => void;
  onCancel: () => void;
}): ReactElement {
  const preview = items.slice(0, REVIEW_PREVIEW_LIMIT);
  const overflow = items.length - preview.length;

  return (
    <div className="action-panel-review">
      <p className="action-panel-help">
        <strong>Review:</strong> you are about to <strong>unfollow</strong>{' '}
        {items.length.toLocaleString()} account{items.length === 1 ? '' : 's'} via the X API. This
        consumes API credits and may be visible to the targets.
      </p>
      <ul className="action-panel-list">
        {preview.map((item) => (
          <li key={item.userId}>
            <code>@{item.username}</code>
          </li>
        ))}
        {overflow > 0 ? (
          <li className="action-panel-list-overflow">
            …and {overflow.toLocaleString()} more
          </li>
        ) : null}
      </ul>
      <div className="action-panel-row">
        <button type="button" className="btn btn-danger" onClick={onConfirm}>
          Confirm and unfollow {items.length}
        </button>
        <button type="button" className="btn btn-ghost" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  );
}

function ActionPanelRunning({
  queue,
  paused,
  onCancel,
}: {
  queue: QueuedAction[];
  paused: boolean;
  onCancel: () => void;
}): ReactElement {
  const completed = queue.filter((a) => a.status === 'completed').length;
  const failed = queue.filter((a) => a.status === 'failed').length;
  const inProgress = queue.find((a) => a.status === 'in_progress');
  return (
    <div>
      <div className="action-panel-row">
        <span>
          {completed} done · {failed} failed · {queue.length} total{' '}
          {paused ? <em className="action-panel-paused">· paused (rate limit)</em> : null}
        </span>
        <button type="button" className="btn btn-ghost" onClick={onCancel}>
          Cancel
        </button>
      </div>
      {inProgress ? (
        <p className="action-panel-help">
          Working on <code>@{inProgress.targetUsername}</code>…
        </p>
      ) : null}
    </div>
  );
}

function ActionPanelDone({
  result,
  queue,
  onDismiss,
}: {
  result: ActionRunResult | null;
  queue: QueuedAction[];
  onDismiss: () => void;
}): ReactElement {
  if (result === null) {
    return (
      <div className="action-panel-row">
        <span>Run finished.</span>
        <button type="button" className="btn btn-ghost" onClick={onDismiss}>
          Dismiss
        </button>
      </div>
    );
  }
  const failedItems = queue.filter((a) => a.status === 'failed');
  return (
    <div>
      <div className="action-panel-row">
        <span>
          <strong>Run finished.</strong> {result.completed} unfollowed · {result.failed} failed ·{' '}
          {result.skipped} skipped
          {result.haltReason !== undefined && result.haltReason !== 'completed' ? (
            <em> · halt: {result.haltReason}</em>
          ) : null}
        </span>
        <button type="button" className="btn btn-ghost" onClick={onDismiss}>
          Dismiss
        </button>
      </div>
      {failedItems.length > 0 ? (
        <details className="action-panel-failures">
          <summary>{failedItems.length} failure(s)</summary>
          <ul className="action-panel-list">
            {failedItems.slice(0, 20).map((a) => (
              <li key={a.id}>
                <code>@{a.targetUsername}</code> — {a.errorMessage ?? 'unknown error'}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}
