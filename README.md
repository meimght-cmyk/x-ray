# X-Ray

> See through your X followers. Spot the bots. Keep your real audience.

**X-Ray** is a local-first, open-source X (Twitter) follower audit tool with transparent rules-based bot scoring. **Free to run end-to-end** — no paid X API tier required for the core workflow.

[![Status](https://img.shields.io/badge/status-pre--v1-orange)](#)
[![Tests](https://img.shields.io/badge/tests-143%20passing-brightgreen)](#)
[![License](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

> **Status:** pre-v1, in active development. The defaults assume the free workflow; the X API integration is hidden behind an "Advanced" disclosure.

## What this does

Helps you audit your X account locally:

- **Imports** your followers and following list from any of three sources (no API key needed for two of them).
- **Scores** each account with a transparent rules engine. Every score shows its reasons — no black-box ML.
- **Reviews** accounts in a dashboard + table; mark `trusted`, `bot`, `never_remove`, or `unfollowed`.
- **Exports** a CSV with one-click profile links — your manual unfollow checklist.

The unfollow itself is something you do by clicking on x.com. X-Ray gives you the prioritised list and tracks what you've handled. Optional: a paid-API path that automates unfollows, kept behind the Advanced toggle.

**Why local-first?** Your follower graph never leaves your browser. No remote backend, no telemetry, no account creation. Everything lives in IndexedDB on your device.

## Quickstart (60 seconds)

```bash
pnpm install
pnpm --filter @xray/extension dev
```

Open `http://localhost:5173/`. Click **Load samples** → see the dashboard with 8 demo accounts → click around. When you're ready for real data, see "Get your data in" below.

## Get your data in (three free paths)

### Path A — X data archive (cleanest, ~24h wait, ToS-clean)

X gives every user the ability to download a full archive of their account, including raw follower/following IDs.

1. Go to **x.com → Settings → Your account → Download an archive of your data**.
2. Wait ~24 hours. X emails you a download link.
3. Unzip the archive. Find `data/follower.js` and `data/following.js`.
4. In X-Ray, click **Import X archive (.js)…** and pick one of those files. Repeat for the other.

**Limitation:** the archive only contains account IDs (no usernames or profile data). The dashboard counts and the manual workflow still work; the per-account scoring will be sparse because most fields are unknown.

### Path B — Browser capture script (fast, ToS-gray)

Run a small JS snippet in your own browser to capture the data x.com renders for you.

1. Open **`scripts/browser-capture.js`** in this repo. Copy the entire file.
2. In a regular browser tab, navigate to `https://x.com/<your-handle>/followers` (or `/following`).
3. Open DevTools (`Cmd+Option+I` on Mac, `Ctrl+Shift+I` elsewhere).
4. Console tab. Paste the snippet. Press Enter. The script auto-scrolls and captures usernames + display names + bios.
5. When it finishes, a JSON file downloads automatically.
6. In X-Ray, click **Import JSON file…** and pick that file. Repeat for the other page.

**ToS note:** X's automation rules technically prohibit "scripting the X website". This snippet is read-only and only touches what's already on your screen, but the policy risk is non-zero. Run sparingly. The user takes the risk.

### Path C — Paste your own JSON

If you already have follower data in another shape, format it as `XAccountSnapshot[]` (see `fixtures/followers.sample.json`) and use **Import JSON file…**.

## The audit loop

Once your data is in:

1. **Dashboard** at the top: quality gauge, distribution donut, count cards, characteristic bars.
2. **Filter** the table with the chips: `Needs action` shows followed bot/review accounts you haven't dealt with.
3. **Click ↗** next to any username — opens that user's profile in a new tab.
4. On x.com: click **Following → Unfollow**.
5. Back in X-Ray: click **✓ Done** on that row. The row is marked `unfollowed` and disappears from the `Needs action` filter.
6. **Export CSV** at any time for a snapshot you can keep offline.

Decisions persist across browser reloads via IndexedDB.

## Advanced — X API (paid, automated unfollows)

Open the **Advanced — X API integration** disclosure to find:

- **Connection panel** — paste a bearer token from your X developer account.
- **API Import** — fetch followers/following directly with pause/resume.
- **Action queue** — feature-flagged batch unfollow with two-step confirmation, throttling, halt-on-auth-error, pause-on-rate-limit, full audit log.

This requires the X API Basic tier (~$200/mo as of 2025). All the scope, rate-limit, and policy notes live in [`docs/x-api-scopes.md`](docs/x-api-scopes.md).

## Repository layout

```
xray/
  apps/
    extension/        Vite + React 19 SPA
  packages/
    scoring/          Pure rules-based account scoring
    storage/          IndexedDB wrappers
    x-api/            Optional X API v2 client
    ui/               Shared components (currently empty)
  scripts/
    browser-capture.js  Paste into DevTools to capture your follower list
  fixtures/             Sample data for development
  docs/                 Spec, scoring model, privacy, policy, threat model
```

## Development

Requires **Node 22+** and **pnpm 10+**.

```bash
pnpm install
pnpm typecheck
pnpm test
pnpm lint
pnpm build
```

## Documentation

- [`docs/getting-started.md`](docs/getting-started.md) — step-by-step user guide
- [`docs/scoring-model.md`](docs/scoring-model.md) — every rule and weight
- [`docs/policy-notes.md`](docs/policy-notes.md) — what this tool is and isn't for
- [`docs/privacy.md`](docs/privacy.md) — full data inventory
- [`docs/threat-model.md`](docs/threat-model.md) — threats + mitigations
- [`docs/privacy-checklist.md`](docs/privacy-checklist.md) — review checklist
- [`docs/x-api-scopes.md`](docs/x-api-scopes.md) — required scopes if you go paid
- [`AGENTS.md`](AGENTS.md) — agent contract for this repo

## License

[MIT](LICENSE) © 2026 Mei. Use it, fork it, ship it.
