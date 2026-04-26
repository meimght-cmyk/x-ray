# Privacy review checklist

A short list to walk through before merging any PR. The goal is to keep the data-flow promises in [`privacy.md`](privacy.md) accurate.

## Persisted state

- [ ] Did this PR add a new IndexedDB store, `localStorage` key, or any other browser-level persisted value?
- [ ] If yes, is it listed in the **Data inventory** table in `privacy.md`?
- [ ] If it holds anything secret (token, OAuth code, etc.), did you update T1/T2 in `threat-model.md`?

## Network calls

- [ ] Did this PR add a `fetch` call to a domain other than `https://api.twitter.com`?
- [ ] If yes, the **Network calls** section in `privacy.md` needs updating, and a justification belongs in this PR description.
- [ ] Are all new outbound calls authenticated only with a token the user supplied, never with a project-shipped secret?

## Audit log

- [ ] Did this PR add a new `AuditEventType`?
- [ ] If yes, does the payload omit the bearer token, OAuth refresh token, raw API responses, and full account profiles?
- [ ] Does the **Audit log scope** section in `privacy.md` still describe what the log captures?

## Export surfaces

- [ ] Did this PR change CSV columns, JSON export shape, or any other user-facing data dump?
- [ ] Run `pnpm test`. Do the snapshot tests in `csv.snapshot.test.ts` still pass? If they intentionally changed, was the snapshot reviewed for accidental field leakage?
- [ ] Run the security test (`security.test.ts`). The token sentinel must not appear in any export.

## Telemetry / analytics

- [ ] Did this PR add an analytics SDK, error-reporting SDK, or "anonymous" beacon?
- [ ] If yes — and a strong yes is required — is it off by default, documented in `privacy.md`, and explainable in one sentence ("collects X for Y, sent to Z")?

## Dependencies

- [ ] Did this PR add a new direct dependency?
- [ ] Does that dependency execute network requests, write to global state, or use post-install scripts?
- [ ] Is the version pinned via the lockfile?

## Consent and reversal

- [ ] Did this PR add a new destructive action (anything that calls a non-GET API endpoint or deletes local data)?
- [ ] Is the action gated on explicit user confirmation?
- [ ] Is there a "back out" path before the action commits?
- [ ] Is the action audit-logged?

## Spec parity

- [ ] Did this PR change how tokens are obtained, stored, refreshed, or revoked?
- [ ] If yes, is the **Token handling** section in `privacy.md` still accurate?
- [ ] Has T1 in `threat-model.md` been re-evaluated against the new behaviour?

If you ticked any "yes" box without a corresponding doc update, fix that before merging.
