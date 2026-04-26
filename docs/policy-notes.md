# Policy notes

X-Ray is built for **account auditing and reviewed account maintenance**. This document records the policy boundaries the codebase enforces and the reasoning behind them.

## Intent

The product helps a user:

- Import their followers and following into a local table.
- Score accounts using transparent rules, not a black-box ML model.
- Review individual accounts and record manual decisions (trusted, bot, never_remove).
- Optionally perform a small number of reviewed unfollow actions via the official X API, after explicit confirmation.

That is the full intended scope.

## Acceptable use

- Personal account auditing.
- Cleaning up bot/inactive followers from your own account.
- Maintaining a reviewed list of accounts you no longer want to follow.
- Exporting your follower/following data for offline analysis.

## Unacceptable use

This project must not be used for, nor extended to support:

- Spam — automated follow-back gaming, mass DM, reply-spam.
- Follower-growth services — auto-follow campaigns, follow-for-follow loops.
- Engagement manipulation — coordinated likes, retweets, replies, view-farming.
- Ban evasion — automated rotation across accounts, throttling specifically to evade detection.
- Targeting other users' accounts.
- Aggressive bulk unfollows of accounts the user has not individually reviewed.

If you find yourself wanting to weaken any of the gates described below, you are probably moving toward one of these uses. Stop.

## How the product enforces this

| Gate                            | Where it lives                                      | What it prevents                                                  |
| ------------------------------- | --------------------------------------------------- | ----------------------------------------------------------------- |
| Action queue is opt-in          | Feature flag `actionQueueEnabled`, default `false`  | The unfollow UI is invisible until the user opts in               |
| Selection requires `followedByMe` | `AccountRow.tsx`, disabled checkbox on others    | Cannot select someone you don't follow (you couldn't unfollow them anyway) |
| Two-step confirmation           | In-app review panel + `window.confirm()`            | A single mis-click never triggers a destructive action            |
| Throttle between actions        | `runActionQueue` `delayBetweenMs` (default 3000ms)  | Avoids "aggressive, indiscriminate" patterns the X rules prohibit |
| Halt on auth errors             | `runActionQueue` halts on 401/403                   | Stops immediately instead of retrying with bad credentials        |
| Pause on rate-limit             | `runActionQueue` waits until `resetAt` on 429       | Respects X's rate-limit signals as the source of truth            |
| Audit log of every attempt      | `auditEvents` IDB store                             | Every action is recoverable for review                            |
| No DOM automation               | The codebase ships no Playwright / Puppeteer driver | Browser-scripted destructive actions are not implemented at all   |

## X policy alignment

This codebase aligns with three explicit X constraints:

1. **Automation rules** prohibit bulk, aggressive, or indiscriminate automated follow / unfollow. The action queue is single-action, throttled, and gated on per-account confirmation.
2. **Automation rules** prohibit non-API automation of the X website. We don't ship that, period.
3. **Block/unblock write endpoints** are Enterprise-only on the X API. We don't expose them. The "force-unfollow" feature popular in commercial competitors (the soft-block trick: block-then-unblock) is intentionally not implemented.

If X changes its rules or pricing, this document and the gates above need a re-read before shipping.

## What we do not implement, and why

| Feature                              | Why omitted                                                                    |
| ------------------------------------ | ------------------------------------------------------------------------------ |
| Block/unblock follower removal       | Enterprise API only; soft-block-as-removal is a policy gray area               |
| DOM automation of `x.com`            | X automation rules; account suspension risk for users                          |
| Mass follow / follow-for-follow      | Spam policy; growth-manipulation tooling has no place here                     |
| "Stealth" / anti-detection logic     | If the action requires hiding, the action is the problem                       |
| Engagement automation (likes, RTs)   | Engagement manipulation, ToS                                                   |
| Multi-account orchestration          | Out of scope; concentrates legal and policy risk                               |
| Cloud-hosted backend                 | Privacy and credential surface, see `privacy.md`                               |
| Refresh-token rotation               | Out of scope for v1; user re-pastes a fresh token if expired                   |

## Claims we will not make

X-Ray is not, and will not be marketed as:

- "Safe to use" — that's the user's judgment given their account context.
- "Undetectable" — the API actions are first-party and visible.
- "No ban" / "guaranteed unbannable" — no tool can promise that.
- "Bypasses rate limits" — we respect them; that's the point.

## Reporting policy concerns

If you believe a feature or default in this codebase violates X policy or the spirit of this document, open an issue. Concrete pointers (rule reference, line of code, policy URL) are appreciated.
