import type { ReactElement } from 'react';

import type { FilterMode } from '../types.js';

const FILTERS: ReadonlyArray<{ value: FilterMode; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'needs_action', label: 'Needs action' },
  { value: 'likely_bot', label: 'Likely bot' },
  { value: 'review', label: 'Review' },
  { value: 'likely_real', label: 'Likely real' },
  { value: 'mutual', label: 'Mutual' },
  { value: 'non_mutual', label: 'Non-mutual' },
  { value: 'trusted', label: 'Trusted' },
  { value: 'marked_bot', label: 'Marked bot' },
  { value: 'unfollowed', label: 'Unfollowed' },
];

interface ToolbarProps {
  filter: FilterMode;
  onFilterChange: (filter: FilterMode) => void;
  search: string;
  onSearchChange: (search: string) => void;
  onExport: () => void;
  onClearAllDecisions: () => void;
  visibleCount: number;
  totalCount: number;
}

export function Toolbar(props: ToolbarProps): ReactElement {
  return (
    <div className="toolbar">
      <div className="toolbar-row">
        <input
          className="search-input"
          type="search"
          placeholder="Search by username or display name…"
          value={props.search}
          onChange={(e) => props.onSearchChange(e.target.value)}
        />

        <div className="toolbar-spacer" />

        <span className="toolbar-count">
          {props.visibleCount} of {props.totalCount}
        </span>

        <button type="button" className="btn" onClick={props.onExport}>
          Export CSV
        </button>
        <button type="button" className="btn btn-ghost" onClick={props.onClearAllDecisions}>
          Clear decisions
        </button>
      </div>

      <div className="toolbar-row">
        {FILTERS.map((f) => (
          <button
            key={f.value}
            type="button"
            className={`chip ${props.filter === f.value ? 'chip-active' : ''}`}
            onClick={() => props.onFilterChange(f.value)}
          >
            {f.label}
          </button>
        ))}
      </div>
    </div>
  );
}
