# Privacy

X-Ray is **local-first**. Nothing leaves the user's browser unless they explicitly trigger an X API call themselves.

## Data inventory

This is everything X-Ray stores and where:

| Data                          | Where                                          | Why                                                                  |
| ----------------------------- | ---------------------------------------------- | -------------------------------------------------------------------- |
| Account snapshots             | IndexedDB (`accountSnapshots`)                 | The followers / following list the user imported                     |
| Bot scores                    | IndexedDB (`botScores`)                        | Cached score per account; re-computed when the model version changes |
| Review decisions              | IndexedDB (`reviewDecisions`)                  | trusted / bot / never_remove markings the user set                   |
| Audit events                  | IndexedDB (`auditEvents`)                      | Append-only log of imports, decisions, scores, exports, actions      |
| Import runs                   | IndexedDB (`importRuns`)                       | One record per import (fixture, JSON, API)                           |
| Bearer token (optional)       | `localStorage` key `xray.bearer-token.v1` | Used to call the X API; only present if the user pasted one          |
| Feature flags                 | `localStorage` key `xray.feature-flags.v1` | `actionQueueEnabled` toggle                                         |

There is no other persisted state.

## Token handling

- We **never collect a password**. The X API integration accepts a bearer token the user obtains through their X developer account.
- The token is stored in `localStorage` so it survives page reloads. **localStorage is accessible to any script that can run on this origin.** This is acceptable for the current local-only build but is not the right mechanism for a published Chrome/Firefox extension. The intended fix when MV3 lands is to swap the storage backend to `chrome.storage.local`, which is not accessible from page scripts. The `TokenStore` interface (`apps/extension/src/lib/secrets.ts`) was designed so that swap is one file.
- The Disconnect button (`ConnectionPanel`) calls `TokenStore.clear()` which removes the localStorage key entirely. There is no remote revocation; the user can also revoke the token in their X developer dashboard.
- The token is **never** included in CSV exports, audit log payloads, or thrown error messages. Step 10 hardening adds a CI test asserting this.

## Network calls

The extension makes network requests **only** when:

1. The user clicks **Fetch my followers** or **Fetch my following** in the API import panel.
2. The user clicks **Confirm and unfollow N** in the action panel.
3. The browser fetches the local Vite-served bundle on first load (or your installed extension's static assets).

All API calls go directly from the user's browser to `https://api.twitter.com`. There is no xray-operated server in the path.

## Telemetry

There is no telemetry. No analytics, no error reporting, no "anonymous usage stats." The codebase contains no SDK or fetch call to any analytics endpoint. If a future PR adds one, it must be:

- Off by default
- Documented explicitly here
- Explainable in one sentence ("collects X for purpose Y, sent to Z")

## User-controlled deletion

Users have two-tiered control over local data:

- **Clear decisions** (toolbar) — wipes the `reviewDecisions` store only. Accounts and scores are preserved.
- **Clear all data** (Importer panel) — wipes every IndexedDB store atomically via `storage.reset()`. Decisions, scores, accounts, audit log, import runs all gone.
- **Disconnect** (Connection panel) — clears the bearer token from localStorage.
- A full reset thus requires two clicks: Disconnect, then Clear all data.

Both destructive operations prompt with `window.confirm()` first.

## CSV export safety

The export route (`rowsToCsv` + `downloadCsv`) only includes columns derived from the displayed table:

- account fields (id, username, display name, bio, follower/following/post counts, verified, mutual)
- score fields (score, label, confidence, reasons)
- decision label

It does **not** include the bearer token, OAuth response payloads, or any value from `localStorage`. A regression test in Step 10 will assert this.

## Audit log scope

The audit log captures:

- Decision changes (set / cleared, with the new value)
- Imports (start, completed, failed) with run IDs and counts
- Re-score sweeps with model versions
- CSV export events with row counts
- Storage resets
- Action queue lifecycle (start, attempt, complete, fail, halt) with target user IDs

It does **not** capture:

- Bearer tokens
- Full account profiles (only IDs and counts)
- Personal data the API returned beyond what's already in `accountSnapshots`

Audit events are local-only and never leave the browser.

## Third-party services

The X API is the only third-party service X-Ray can talk to, and only when the user initiates a fetch or unfollow. See [`x-api-scopes.md`](x-api-scopes.md) for what we send and request.

## Reporting privacy concerns

If you spot stored data not listed in the inventory above, or a code path that contradicts these claims, open an issue with a file:line pointer.
