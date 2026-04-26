import type { ReactElement } from 'react';

import type { ReviewDecisionLabel } from '@xray/scoring';

import type { ScoredRow } from '../types.js';

interface AccountRowProps {
  row: ScoredRow;
  showSelection: boolean;
  selected: boolean;
  onToggleSelected: (userId: string) => void;
  onDecide: (userId: string, label: ReviewDecisionLabel | 'clear') => void;
}

function formatNumber(value: number | undefined): string {
  return value === undefined ? '—' : value.toLocaleString();
}

function relationshipLabel(rel: ScoredRow['account']['relationship']): string {
  if (rel.mutual === true) return 'Mutual';
  if (rel.followsMe === true) return 'Follows you';
  if (rel.followedByMe === true) return 'You follow';
  return '—';
}

export function AccountRow({
  row,
  showSelection,
  selected,
  onToggleSelected,
  onDecide,
}: AccountRowProps): ReactElement {
  const { account, score, decision } = row;
  const selectable = account.relationship.followedByMe === true;
  const profileUrl = `https://x.com/${account.username}`;

  return (
    <tr>
      {showSelection ? (
        <td className="select-cell">
          <input
            type="checkbox"
            checked={selected}
            disabled={!selectable}
            title={selectable ? 'Select for unfollow' : 'You do not follow this account'}
            onChange={() => onToggleSelected(account.id)}
            aria-label={`Select @${account.username}`}
          />
        </td>
      ) : null}
      <td>
        <div className="username-cell">
          <code>@{account.username}</code>
          <a
            className="profile-link"
            href={profileUrl}
            target="_blank"
            rel="noopener noreferrer"
            title={`Open ${profileUrl} in a new tab`}
          >
            ↗
          </a>
        </div>
      </td>
      <td>{account.displayName ?? ''}</td>
      <td className="num">{formatNumber(account.followersCount)}</td>
      <td className="num">{formatNumber(account.followingCount)}</td>
      <td className="num">{formatNumber(account.postCount)}</td>
      <td>{relationshipLabel(account.relationship)}</td>
      <td className="num">
        <strong>{score.score}</strong>
        <div className="confidence">{score.confidence}</div>
      </td>
      <td>
        <span className={`label label-${score.label}`}>{score.label.replace('_', ' ')}</span>
      </td>
      <td>
        <div className="reasons">
          {score.reasons.length === 0 ? <span className="reasons-empty">—</span> : null}
          {score.reasons.map((r) => (
            <span
              key={`${r.code}-${r.weight}`}
              className="chip chip-reason"
              title={r.explanation}
            >
              {r.code} ({r.weight > 0 ? '+' : ''}
              {r.weight})
            </span>
          ))}
        </div>
      </td>
      <td>
        <div className="decisions">
          <span className={`badge badge-${decision.decision}`}>
            {decision.decision.replace('_', ' ')}
          </span>
          <div className="decision-buttons">
            <button
              type="button"
              className="btn-mini"
              onClick={() => onDecide(account.id, 'trusted')}
              disabled={decision.decision === 'trusted'}
            >
              Trust
            </button>
            <button
              type="button"
              className="btn-mini"
              onClick={() => onDecide(account.id, 'bot')}
              disabled={decision.decision === 'bot'}
            >
              Bot
            </button>
            <button
              type="button"
              className="btn-mini"
              onClick={() => onDecide(account.id, 'never_remove')}
              disabled={decision.decision === 'never_remove'}
            >
              Never remove
            </button>
            <button
              type="button"
              className="btn-mini btn-unfollowed"
              onClick={() => onDecide(account.id, 'unfollowed')}
              disabled={decision.decision === 'unfollowed'}
              title="Mark as already unfollowed (or done)"
            >
              ✓ Done
            </button>
            <button
              type="button"
              className="btn-mini btn-ghost"
              onClick={() => onDecide(account.id, 'clear')}
              disabled={decision.decision === 'unknown'}
            >
              Clear
            </button>
          </div>
        </div>
      </td>
    </tr>
  );
}
