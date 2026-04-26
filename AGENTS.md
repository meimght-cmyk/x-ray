# AGENTS.md

## Product goal

Build a local-first open-source X/Twitter follower and following audit tool.

The app should help users:

- import their followers/following,
- score likely bots/inactive/low-quality accounts,
- manually review accounts,
- whitelist/trust accounts,
- export CSV reports,
- optionally perform reviewed API-based maintenance actions where allowed.

## Non-goals

Do not build:

- stealth automation,
- anti-detection logic,
- browser DOM click automation for destructive actions,
- password collection,
- cookie exfiltration,
- mass follow/unfollow growth tools,
- "no ban" claims,
- rate-limit bypasses,
- engagement manipulation features.

## Technical stack

Use:

- TypeScript
- React
- Vite
- Manifest V3
- pnpm workspaces
- Vitest
- IndexedDB for local data

## Architecture

Keep scoring pure and testable in `packages/scoring`.

Keep X API access isolated in `packages/x-api`.

Keep destructive actions behind explicit review and feature flags.

All data should be local-first unless the user explicitly connects an API account.

## Safety and policy

Use official APIs where possible.

Do not automate the X website.

Do not implement block/unblock follower removal unless an explicit Enterprise API mode is added.

Always show dry-run/review before destructive actions.

## Testing expectations

Before finishing any task, run:

- `pnpm lint`
- `pnpm typecheck`
- `pnpm test`
- `pnpm build`

If a command fails, fix the issue or document the exact failure.
