# Scoring model

Implemented in [`packages/scoring`](../packages/scoring). Current model version: `0.1.0`.

## Principles

- **Transparent.** Every score must show its reasons.
- **Rules-based first.** No ML in v1.
- **Conservative defaults.** Unknowns lean toward "review", not "remove".
- **User-overridable.** A `never_remove` decision forces score to 0.

## Label thresholds

| Score range | Label         |
| ----------- | ------------- |
| 0–39        | likely_real   |
| 40–69       | review        |
| 70–100      | likely_bot    |

## Rules and weights

| Rule                              | Reason code                       | Weight | Trigger                                                            |
| --------------------------------- | --------------------------------- | -----: | ------------------------------------------------------------------ |
| Empty bio                         | `EMPTY_BIO`                       |    +15 | `bio` present and trimmed length is 0                              |
| Very short bio                    | `EMPTY_BIO`                       |    +10 | `bio` trimmed length is 1–19                                       |
| Default avatar URL                | `DEFAULT_OR_LOW_QUALITY_AVATAR`   |    +10 | `profileImageUrl` matches `/default_profile|placeholder/i`         |
| Suspicious username (user-prefix) | `SUSPICIOUS_USERNAME`             |    +15 | `^user\d+$`                                                        |
| Suspicious username (long digits) | `SUSPICIOUS_USERNAME`             |    +15 | 6+ consecutive digits anywhere                                     |
| Suspicious username (digit ratio) | `SUSPICIOUS_USERNAME`             |    +15 | length ≥ 6 and digits make up > 50%                                |
| High following / low followers    | `HIGH_FOLLOWING_LOW_FOLLOWERS`    |    +20 | `following > 5000` and `followers / following < 0.05`              |
| High following / low followers    | `HIGH_FOLLOWING_LOW_FOLLOWERS`    |    +15 | `following > 1000` and `followers < 25`                            |
| No posts                          | `NO_POSTS`                        |    +10 | `postCount === 0`                                                  |
| Very new account                  | `VERY_NEW_ACCOUNT`                |    +10 | account age < 30 days and `following > 100`                        |
| Extreme post rate                 | `EXTREME_POST_RATE`               |    +10 | `postCount / ageDays > 50`                                         |
| Protected account                 | `PROTECTED_ACCOUNT`               |      0 | `protected === true` (informational only)                          |
| Verified                          | `VERIFIED_ACCOUNT_REDUCTION`      |    −20 | `verified === true`                                                |
| Mutual                            | `MUTUAL_REDUCTION`                |    −15 | `relationship.mutual === true`                                     |
| User-marked never_remove          | `USER_WHITELISTED`                |   −100 | passed `ReviewDecision` with `decision === 'never_remove'`         |

The score is the sum of all firing rules, then clamped to `[0, 100]`. A `never_remove` decision short-circuits scoring entirely and emits a single `USER_WHITELISTED` reason.

## Confidence

Confidence reflects how much input data the score is built on, not the strength of the conclusion:

| Fields present (of bio, avatar, createdAt, followers, following, posts, verified) | Confidence |
| --------------------------------------------------------------------------------- | ---------- |
| 0–3                                                                               | low        |
| 4–5                                                                               | medium     |
| 6–7                                                                               | high       |

## Versioning

Bump `SCORING_MODEL_VERSION` whenever rules or weights change. The extension re-scores all stored accounts when the version changes (Step 5).

## Known limitations

- Username heuristics are tuned conservatively — `matt2024`-style handles do not trigger.
- Default-avatar detection only catches URL patterns. It cannot tell if a custom avatar is low-quality.
- Post-rate detection requires both `createdAt` and `postCount`. Missing either field skips the rule rather than guessing.
- "Inactive" detection (last-active timestamp) is not in v1 — it requires data the X API does not consistently expose.
