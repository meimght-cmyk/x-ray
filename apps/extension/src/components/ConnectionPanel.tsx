import { useState, type ReactElement } from 'react';

import type { XApiUser } from '@xray/x-api';

import type { TokenRecord } from '../lib/secrets.js';

interface ConnectionPanelProps {
  tokenRecord: TokenRecord | null;
  meUser: XApiUser | null;
  meError: string | null;
  verifying: boolean;
  onConnect: (token: string, label?: string) => Promise<void>;
  onDisconnect: () => Promise<void>;
}

export function ConnectionPanel(props: ConnectionPanelProps): ReactElement {
  const [token, setToken] = useState('');
  const [label, setLabel] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  if (props.tokenRecord !== null) {
    return (
      <div className="connection-panel connected">
        <div className="connection-status">
          <strong>X API connected</strong>
          {props.verifying ? <> · verifying…</> : null}
          {props.meUser !== null ? (
            <>
              {' · '}
              <code>@{props.meUser.username}</code>
            </>
          ) : null}
          {props.tokenRecord.label !== undefined && props.tokenRecord.label.length > 0 ? (
            <> · {props.tokenRecord.label}</>
          ) : null}
        </div>
        {props.meError !== null ? (
          <div className="connection-error">{props.meError}</div>
        ) : null}
        <button
          type="button"
          className="btn btn-ghost"
          onClick={() => void props.onDisconnect()}
        >
          Disconnect
        </button>
      </div>
    );
  }

  if (!showForm) {
    return (
      <div className="connection-panel">
        <div className="connection-row">
          <span className="connection-help-inline">
            X API not connected. Bearer-token paste only — no password collection. See{' '}
            <code>docs/x-api-scopes.md</code>.
          </span>
          <button type="button" className="btn" onClick={() => setShowForm(true)}>
            Add bearer token
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="connection-panel">
      <form
        className="connection-form"
        onSubmit={(e) => {
          e.preventDefault();
          const trimmed = token.trim();
          if (trimmed.length === 0) {
            setSubmitError('Token cannot be empty.');
            return;
          }
          setSubmitError(null);
          void props
            .onConnect(trimmed, label.trim().length > 0 ? label.trim() : undefined)
            .then(() => {
              setToken('');
              setLabel('');
              setShowForm(false);
            })
            .catch((err: unknown) => {
              setSubmitError(err instanceof Error ? err.message : 'failed to save token');
            });
        }}
      >
        <p className="connection-help">
          Paste an X API v2 bearer token. Required scopes: <code>users.read</code>,{' '}
          <code>tweet.read</code>, <code>follows.read</code>, <code>follows.write</code>,{' '}
          <code>offline.access</code>. Token stays on this device.
        </p>
        <input
          type="text"
          placeholder="Optional label (e.g. @username)"
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          className="search-input"
          autoComplete="off"
        />
        <textarea
          placeholder="Bearer token"
          value={token}
          onChange={(e) => setToken(e.target.value)}
          className="connection-token-input"
          rows={3}
          autoComplete="off"
          spellCheck={false}
        />
        {submitError !== null ? <div className="connection-error">{submitError}</div> : null}
        <div className="connection-form-actions">
          <button type="submit" className="btn" disabled={token.trim().length === 0}>
            Save token
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => {
              setToken('');
              setLabel('');
              setSubmitError(null);
              setShowForm(false);
            }}
          >
            Cancel
          </button>
        </div>
      </form>
    </div>
  );
}
