# Threat model

This document enumerates the threats X-Ray faces, current mitigations, and residual risk. Update it whenever a PR changes a data flow, adds a network call, or changes how secrets are stored.

## Trust boundaries

```
┌──────────────────────────────────────────┐
│ User's browser                           │
│ ┌──────────────────────────────────────┐ │
│ │ X-Ray SPA                        │ │
│ │   IndexedDB     localStorage         │ │
│ │   (account data, scores)  (token, flags) │
│ └────────────┬─────────────────────────┘ │
│              │                           │
└──────────────┼───────────────────────────┘
               │ TLS
               ▼
       https://api.twitter.com  (X-operated)
```

There is no xray-operated server. Every data path is either fully in-browser or directly between the user and X.

## Threats

### T1 — Bearer token theft via hostile script on origin

**Scenario.** A malicious dependency, browser extension, or XSS payload runs in the page context and reads `localStorage['xray.bearer-token.v1']`.

**Impact.** Full X API access until the user revokes the token. The thief can read followers/following, post (if the token has `tweet.write`), or unfollow.

**Mitigations.**

- The token never appears in the React tree, props, audit log, CSV, or `console`.
- The dependency surface is minimal: `react`, `react-dom`, `idb`, `zod`, `@vitejs/plugin-react`, `vite`, `vitest`, `eslint`, `prettier`, `typescript-eslint`, `fake-indexeddb` (test only).
- We don't load any third-party scripts in the page (no analytics, no CDN-served libraries).
- The Disconnect button removes the token immediately.

**Residual risk.** **High** until the codebase moves to a real Manifest V3 extension. `localStorage` is reachable from any script that runs on the origin. The TokenStore interface is designed so the swap to `chrome.storage.local` is a single new implementation.

### T2 — Token leak through CSV / logs / errors

**Scenario.** A code change accidentally interpolates the token into a CSV cell, audit-log payload, or thrown error message. A user shares the CSV with a colleague; the token leaks.

**Impact.** Same as T1.

**Mitigations.**

- `rowsToCsv` only reads from the `ScoredRow` structure — never from `TokenStore` or `localStorage`.
- The audit log writers in `App.tsx`, `api-import.ts`, `action-queue.ts` only pass structured fields (IDs, counts, status codes) — no token interpolation.
- A regression test (`security.test.ts`) places a sentinel token in localStorage, drives a representative end-to-end scenario, and asserts the sentinel doesn't appear in audit log JSON or CSV output.

**Residual risk.** Low. CI catches the regression on every push.

### T3 — Aggressive / indiscriminate use of the action queue

**Scenario.** A user runs a 5,000-account unfollow without review.

**Impact.** Account suspension or shadow-ban under X's automation rules. Reputational damage to the project.

**Mitigations.**

- `actionQueueEnabled` feature flag, default false.
- Selection is gated: only `relationship.followedByMe === true` accounts are selectable.
- Two-step confirmation: in-app review screen → `window.confirm()` modal.
- Throttle between actions: 3000 ms default.
- Halt on 401/403; pause on 429 until reset.
- Audit log records every attempt for forensics.
- Documentation in `docs/policy-notes.md` enumerates the unacceptable use cases.

**Residual risk.** Low at the tool level; ultimately the user can override safety prompts. We do not market the tool as "safe."

### T4 — Malicious imported JSON

**Scenario.** A user imports a JSON file (e.g. shared by a friend, downloaded from a forum) that contains crafted fields intending to crash, inject, or corrupt local state.

**Impact.** Crash of the SPA, polluted local state, possible XSS via stored values rendered later.

**Mitigations.**

- `parseAccountsJson` validates structure with zod (`XAccountArraySchema`). Bad fields throw `ImportValidationError` with the offending path.
- React escapes string values by default; bio/displayName/etc. are rendered as text content, never `innerHTML`.
- IDs are used in URL paths (`/2/users/{id}/...`) only after `encodeURIComponent`.

**Residual risk.** Low. Zod schema rejects the obvious shape attacks. Field-content XSS is bounded by React's default escaping.

### T5 — Supply-chain compromise

**Scenario.** A direct or transitive dependency publishes a malicious version that exfiltrates `localStorage` or makes unexpected fetch calls.

**Impact.** Full token theft (see T1). Possible exfiltration of imported follower data.

**Mitigations.**

- Minimal direct dependencies (see T1 list).
- `pnpm-lock.yaml` pins all transitive versions; CI runs `pnpm install --frozen-lockfile`.
- `.npmrc` does not enable post-install scripts; pnpm 10 ignores them by default.

**Residual risk.** Medium. Standard JS supply-chain risk. Future hardening: SBOM generation, automated dep-update review.

### T6 — Browser storage clearing / device loss

**Scenario.** User clears browser data, switches devices, or has their profile reset.

**Impact.** All decisions and audit logs are lost. The user must re-import.

**Mitigations.**

- Local-first is the design contract; this is acceptable.
- CSV export gives the user a portable backup.

**Residual risk.** None — by design.

### T7 — IndexedDB quota exhaustion

**Scenario.** The user imports an enormous follower list (hundreds of thousands), exceeding the browser's IndexedDB quota.

**Impact.** Import fails partway. Existing data may or may not be accessible depending on the failure mode.

**Mitigations.**

- Per-page upserts are atomic transactions — partial imports leave a consistent DB.
- Step 7 surfaces an error message with the cause.

**Residual risk.** Low for typical accounts; medium for accounts with >100k followers. We do not currently warn on approaching quota.

### T8 — X API abuse / rate-limit DoS

**Scenario.** A misuse of the import or action queue exhausts the user's API credit budget or triggers a temporary block from X.

**Impact.** API access disabled for the user for some window. No impact on X-Ray data.

**Mitigations.**

- The X API client (`@xray/x-api`) implements exponential backoff with jitter on 429, capped to time-until-reset.
- The action queue throttles between operations and stops on 401/403.

**Residual risk.** Low. X's own rate limiting is the source of truth.

### T9 — Stale scoring decisions

**Scenario.** The scoring model is updated (rules added or weights changed) but the cached scores in IndexedDB remain at the old version.

**Impact.** UI shows stale scores; decisions made on stale scores may be wrong.

**Mitigations.**

- `BotScore.modelVersion` is stamped on every score.
- `refreshFromStorage` calls `scores.deleteOtherThanVersion(SCORING_MODEL_VERSION)` on app load and re-scores any account missing a current-version score.
- The sweep is audit-logged.

**Residual risk.** None.

### T10 — User confusion between "decisions" and "destructive actions"

**Scenario.** The user marks accounts as `bot` expecting them to be unfollowed automatically, or assumes "Clear decisions" also undoes API actions.

**Impact.** User-perceived data loss; possible hesitation to use the tool.

**Mitigations.**

- The UI separates "Decision" (a manual flag) from "Action queue" (a destructive run).
- `Clear decisions` only clears the `reviewDecisions` IDB store. `Clear all data` is a separate, sterner button.
- The action queue's review screen explicitly says "you are about to **unfollow**".

**Residual risk.** Low; could improve with a one-time first-run tour. Not in v1.

## Out of scope (for now)

These are not currently in the threat model but should be revisited before public release:

- Cross-site request forgery against state-changing operations (no relevant operations exist on a same-origin GET right now).
- Social engineering attacks on the OAuth flow (no PKCE flow yet; user obtains the token externally).
- Defenses against a malicious browser extension installed by the user (out-of-scope for any web app).
