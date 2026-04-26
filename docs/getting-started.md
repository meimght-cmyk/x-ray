# Getting started

A step-by-step walkthrough for the **free** workflow. The X API path is at the bottom.

## Prerequisites

- Node 22+ and pnpm 10+ installed
- A normal (non-incognito) browser — IndexedDB needs to persist
- A few minutes to scroll your follower list, or 24 hours to wait for an X archive

## 0. Run X-Ray locally

```bash
git clone <repo-url> xray    # or however you got the code
cd xray
pnpm install
pnpm --filter @xray/extension dev
```

Open **http://localhost:5173/**.

## 1. Try with sample data first

Before importing anything real:

1. Click **Load samples** in the Importer bar (top of page).
2. Eight demo accounts appear in the table. The dashboard fills in: gauge, distribution, count cards, bars.
3. Click any reason chip to see the explanation.
4. Click the **↗** next to a username — opens `https://x.com/<handle>` in a new tab.
5. Click a **Trust** / **Bot** / **✓ Done** button to see decisions persist (refresh the page; they're still there).
6. Click **Export CSV** to see what comes out.
7. When you've explored enough: **Clear all data** wipes IndexedDB.

## 2. Get your real data in (pick one)

### Option A — X data archive (most ToS-friendly, slowest)

1. On x.com: **Settings → Your account → Download an archive of your data**.
2. Confirm via password / 2FA. X queues the archive.
3. ~24 hours later, X emails you a download link. Click it. You get a `.zip`.
4. Unzip. Look inside the archive's `data/` folder. You want either:
   - `follower.js` — accounts that follow you
   - `following.js` — accounts you follow
5. In X-Ray, click **Import X archive (.js)…** and pick the file.
6. Repeat for the other one. The merge logic detects mutual follows automatically.

**What you get:** account IDs, plus mutual detection if you import both files. **What you don't get:** usernames, bios, profile data. Dashboard counts work; per-account scoring is sparse.

### Option B — Browser capture (fastest, ToS-gray)

Captures rendered data from x.com using a small read-only DevTools snippet.

1. In X-Ray, open the **Importer** bar — note the **Import JSON file…** button.
2. Open `scripts/browser-capture.js` in this repo. Copy the **entire file** to your clipboard.
3. In a separate browser tab, log into x.com.
4. Navigate to `https://x.com/<your-handle>/followers`.
5. Open DevTools: `Cmd+Option+I` (Mac) or `Ctrl+Shift+I` (Windows/Linux).
6. Click the **Console** tab.
7. Paste the snippet. Press Enter.
8. Wait. The page auto-scrolls. The console prints `[xray-capture] Starting capture of followers…`.
9. When it stops scrolling and prints `Done. Captured N followers. JSON download triggered.`, a JSON file downloads.
10. Repeat at `https://x.com/<your-handle>/following`.
11. Back in X-Ray: **Import JSON file…** → pick the downloaded JSONs one at a time.

**What you get:** usernames, display names, bios, verified flag for each user. The full scoring engine works on this data.

**Caveats:**

- X automation rules technically prohibit "scripting the X website". This snippet is read-only and only touches what's already on your screen — minimal interpretation — but the risk is not zero. Run sparingly.
- DOM selectors may break when X redesigns. If capture drops to zero, edit `scripts/browser-capture.js` and tweak the selectors near the top.
- Very large lists (>5,000 followers) can take a while to scroll through. Don't navigate away.

### Option C — Paste your own JSON

If you have follower data from another tool already in JSON, conform it to `XAccountSnapshot[]` (see `fixtures/followers.sample.json` for the shape) and use **Import JSON file…**.

## 3. Audit the imported data

Once data is loaded, the dashboard appears.

### Read the dashboard

- **Quality gauge** — `% of accounts that scored "likely real"`. 70+ is Outstanding, 40-69 Solid, 0-39 Modest.
- **Distribution donut** — likely_real / review / likely_bot split with absolute counts.
- **Count cards** — bots, review, real, mutuals.
- **Stats row** — total imported, followers, following, mutuals, verified.
- **Following Characteristics** — how often each rule fired across the imported set.

### Filter the table

The toolbar above the table has filter chips:

- **All** — everyone.
- **Needs action** ← *use this for the cleanup pass*. Shows followed accounts the engine flagged (bot or review) that you haven't yet trusted, whitelisted, or marked unfollowed.
- **Likely bot / Review / Likely real** — by score label.
- **Mutual / Non-mutual** — by relationship.
- **Trusted / Marked bot / Unfollowed** — by your prior decisions.

Search by username or display name in the box on the left.

### Mark decisions on each row

Each row's **Decision** column has buttons:

- **Trust** — confident this is real. Locks the row; comes back as `trusted` in future imports.
- **Bot** — confirmed bad actor. Helpful for filtering.
- **Never remove** — protected from any destructive action. Forces score to 0.
- **✓ Done** — you've handled this one (typically: just unfollowed it on x.com). Hides from `Needs action` filter.
- **Clear** — back to `unknown`.

## 4. Manually unfollow (the free workflow)

```
For each row in [Filter: Needs action]:
  1. Click the ↗ next to the username. Profile opens in a new tab.
  2. On x.com: click Following → Unfollow.
  3. Back in X-Ray: click ✓ Done on that row.
  4. Repeat.
```

The `Needs action` filter shrinks as you mark rows done. When it's empty, you're finished. Tedious but free, and ToS-clean if you got the data via Path A.

### Want a checklist offline?

Click **Export CSV**. The CSV includes a `profileUrl` column with `https://x.com/<username>` for every row. Open in Sheets/Excel, sort by score descending, work the list.

## 5. Reset / re-audit later

- **Toolbar → Clear decisions** wipes only your trust/bot/never_remove/done markings. Accounts and scores stay.
- **Importer → Clear all data** wipes everything (accounts, scores, decisions, audit log).
- To re-audit, just import again — newer imports merge with existing data (same id replaces the snapshot, decisions stick).

---

## Optional — X API path (paid, automated)

If you have an X developer account on the **Basic tier or higher** (~$200/mo as of 2025), you can skip the manual unfollow loop.

Open the **Advanced — X API integration (paid)** disclosure on the page. The panels there:

1. **Paste your bearer token** in the Connection panel. Required scopes: `users.read`, `tweet.read`, `follows.read`, `follows.write`, `offline.access`. See [`x-api-scopes.md`](x-api-scopes.md) for how to get one.
2. **Fetch my followers** / **Fetch my following** in the API Import panel — pulls real data with pagination, rate-limit handling, and pause/resume.
3. In the Actions panel, **enable the action queue** (off by default), select followed bot/review accounts via checkbox, click **Review N** → **Confirm and unfollow N**. The runner halts on auth errors, pauses on 429, and audit-logs every attempt.

The audit log captures every attempted action. The action queue is gated, throttled, and reversible only by manually re-following — same as the manual path.

## Common gotchas

- **Browser private/incognito mode**: IndexedDB might not persist across sessions. Use a normal window.
- **Quality score is 0**: you have no data, or every imported account scored ≥ 40. Not a bug.
- **Scoring looks sparse after archive import**: that's expected. The X archive only contains IDs. Use Option B (browser capture) if you want full scoring data, or accept the sparse audit.
- **Token expired (paid path)**: typical X access tokens last ~2 hours. Re-paste a fresh one.
- **Refresh during a paid run**: in-progress unfollows may complete on X but the queue UI loses track. Audit log is the source of truth.
