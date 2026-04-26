import { useMemo, type ChangeEvent, type ReactElement } from 'react';

import type { ReviewDecisionLabel } from '@xray/scoring';

import type { ScoredRow } from '../types.js';

import { AccountRow } from './AccountRow.js';

interface AccountsTableProps {
  rows: ScoredRow[];
  showSelection: boolean;
  selectedIds: Set<string>;
  onToggleSelected: (userId: string) => void;
  onToggleSelectAllVisible: (selectAll: boolean) => void;
  onDecide: (userId: string, label: ReviewDecisionLabel | 'clear') => void;
}

export function AccountsTable(props: AccountsTableProps): ReactElement {
  const selectableRows = useMemo(
    () => props.rows.filter((r) => r.account.relationship.followedByMe === true),
    [props.rows],
  );
  const allVisibleSelected =
    selectableRows.length > 0 &&
    selectableRows.every((r) => props.selectedIds.has(r.account.id));
  const someVisibleSelected =
    !allVisibleSelected && selectableRows.some((r) => props.selectedIds.has(r.account.id));

  if (props.rows.length === 0) {
    return (
      <div className="empty-state">
        <p>No accounts match the current filter.</p>
      </div>
    );
  }

  return (
    <table className="accounts-table">
      <thead>
        <tr>
          {props.showSelection ? (
            <th className="select-cell">
              <input
                type="checkbox"
                checked={allVisibleSelected}
                ref={(input): void => {
                  if (input) input.indeterminate = someVisibleSelected;
                }}
                onChange={(e: ChangeEvent<HTMLInputElement>) =>
                  props.onToggleSelectAllVisible(e.target.checked)
                }
                disabled={selectableRows.length === 0}
                aria-label="Select all visible followed accounts"
              />
            </th>
          ) : null}
          <th>Username</th>
          <th>Display name</th>
          <th className="num">Followers</th>
          <th className="num">Following</th>
          <th className="num">Posts</th>
          <th>Relationship</th>
          <th className="num">Score</th>
          <th>Label</th>
          <th>Reasons</th>
          <th>Decision</th>
        </tr>
      </thead>
      <tbody>
        {props.rows.map((row) => (
          <AccountRow
            key={row.account.id}
            row={row}
            showSelection={props.showSelection}
            selected={props.selectedIds.has(row.account.id)}
            onToggleSelected={props.onToggleSelected}
            onDecide={props.onDecide}
          />
        ))}
      </tbody>
    </table>
  );
}
