# X API access requirements

This document describes what the optional X API integration in `@xray/x-api` needs to function. Setting up an X developer account, creating an app, and provisioning an OAuth 2.0 client are the user's responsibility — X-Ray does not provide credentials.

## Tier requirements

X-Ray targets the X API v2. The relevant endpoints used by `@xray/x-api` are:

| Endpoint                                    | Method | Purpose                                  |
| ------------------------------------------- | ------ | ---------------------------------------- |
| `/2/users/me`                               | GET    | Identify the authenticated account       |
| `/2/users/{id}/followers`                   | GET    | Paginate followers                       |
| `/2/users/{id}/following`                   | GET    | Paginate accounts the user follows       |
| `/2/users/{id}/following/{target_user_id}`  | DELETE | Unfollow an account the user follows     |

The currently active X API pricing model is credit-based per-call. Confirm the per-endpoint cost in your developer portal before running large imports — the total cost depends on follower/following count and pagination.

> **Block / unblock follower removal is not supported here.** X documents block/unblock write endpoints as Enterprise-only. `@xray/x-api` deliberately does not expose them. Follower removal in v1 is either Enterprise-via-future-mode or manual.

## OAuth 2.0 scopes

X-Ray uses **OAuth 2.0 Authorization Code with PKCE** (User Context). It never collects passwords. The scopes the bearer token must include:

| Scope                | Why X-Ray needs it                                           |
| -------------------- | ---------------------------------------------------------------- |
| `users.read`         | Resolve the authenticated user (`/2/users/me`) and follower data |
| `tweet.read`         | Required by X for most v2 GET endpoints, even when not reading tweets |
| `follows.read`       | List followers and following                                     |
| `follows.write`      | Required for `unfollow`                                          |
| `offline.access`     | Lets the extension obtain a refresh token, so the user does not have to re-authenticate every hour |

Request all five at the consent step. If the user declines `follows.write` the extension stays in audit-only mode and the action queue (Step 8) refuses to enqueue unfollows.

## Rate-limit response headers

`@xray/x-api` parses three response headers and surfaces them on every API result as `RateLimitInfo`:

- `x-rate-limit-limit` — the cap for the current window
- `x-rate-limit-remaining` — calls left in the window
- `x-rate-limit-reset` — Unix timestamp **in seconds** when the window resets

When a `429 Too Many Requests` is returned, the client backs off; if the reset time arrives before the computed exponential-backoff delay, the client waits for the reset instead of overshooting it.

## Retry policy

Implemented in [`packages/x-api/src/index.ts`](../packages/x-api/src/index.ts):

- **Retried**: HTTP 429 and 5xx, plus thrown network errors (`fetch` rejection).
- **Never retried**: 400, 401, 403, 404. These are typically configuration or authorization problems — retrying makes them worse.
- **Default budget**: 3 retries per call, exponential backoff starting at 1000 ms with ±25% jitter, capped to time-until-reset for 429 responses.
- **Configurable**: `maxRetries`, `initialBackoffMs`, `sleep`, `random`, and `now` are all options on `createXApiClient` so tests and integration code can pin or replace them.

## What this client does *not* do

- It does not store, refresh, or rotate tokens. That belongs to the consumer (Step 7).
- It does not implement OAuth bootstrap. Consumers obtain a bearer token externally.
- It does not call any v1.1 endpoints.
- It does not call streaming endpoints.
- It does not implement any write action other than `unfollow`. Block / mute / hide-replies are intentionally excluded.

## Costs and cautions

- A full followers/following sync of an account with thousands of followers can consume a meaningful share of a monthly credit allowance. Use pagination cursors and pause/resume from Step 7 rather than re-fetching from scratch.
- X automation rules prohibit bulk, aggressive, or indiscriminate automated follow/unfollow. Even with the right scopes, X-Ray enforces this through the reviewed action queue (Step 8) — every action is gated on explicit user confirmation.
- Be careful with logs: bearer tokens must never be written to the audit log, CSV export, or dev-console output. The Step 10 hardening pass adds tests asserting tokens never appear in those surfaces.
