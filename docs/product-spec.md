# Product spec

> Stub. Expanded in later steps.

## One-line goal

A local-first browser extension that lets a user audit their X followers/following, score likely bots and inactive accounts using transparent rules, manually review, and optionally perform reviewed API-based actions.

## Phases

1. **Audit-only** — fixture-driven dashboard. No X integration.
2. **API import** — OAuth-based read of followers/following.
3. **Review workflow** — bulk select with required confirmation.
4. **Reviewed action queue** — API unfollow only, behind feature flag.
5. **Follower removal** — Enterprise API mode or manual mode only. No DOM clicking.

## Out of scope

- Mass-follow / growth automation
- DOM-driven destructive actions
- Cloud-hosted backend
- Password collection
- Stealth or anti-detection logic
