/*
 * X-Ray browser capture
 *
 * Paste this entire file into the DevTools Console on your X followers
 * or following page. It auto-scrolls, captures username + display name
 * from rendered user cells, and downloads a JSON file you can drop into
 * X-Ray via "Import JSON file...".
 *
 * Usage:
 *   1. Open https://x.com/<your-handle>/followers
 *      (or .../following or .../verified_followers)
 *   2. Open DevTools (Cmd+Option+I on Mac, Ctrl+Shift+I on Windows/Linux).
 *   3. Console tab. Paste this entire file. Press Enter.
 *   4. Wait. The script auto-scrolls. When the page stops growing,
 *      it stops and triggers a JSON download.
 *   5. Repeat for the other page (followers vs following) if you want
 *      both. Mutual detection works as long as both lists land in
 *      X-Ray.
 *
 * Important:
 *   - Reads only what's already on screen as you scroll. No writes.
 *   - X's automation rules technically prohibit "scripting the X
 *     website". Read-only capture of your own list is the smallest
 *     possible interpretation, but the policy risk is non-zero.
 *     Run sparingly and at your own risk.
 *   - DOM selectors below may break when X redesigns. Tweak the
 *     CELL_SELECTOR / NAME_SELECTOR if capture drops to zero.
 */

(() => {
  const HOSTS = ['x.com', 'twitter.com'];
  const okHost = HOSTS.some((h) => location.hostname.endsWith(h));
  if (!okHost) {
    console.error('[xray-capture] Run this on x.com or twitter.com.');
    return;
  }

  const path = location.pathname;
  const isFollowers =
    path.endsWith('/followers') || path.endsWith('/verified_followers');
  const isFollowing = path.endsWith('/following');
  if (!isFollowers && !isFollowing) {
    console.error(
      '[xray-capture] Navigate to your /followers, /verified_followers, or /following page first.',
    );
    return;
  }

  const list = isFollowers ? 'followers' : 'following';
  const now = new Date().toISOString();

  const CELL_SELECTOR = '[data-testid="UserCell"]';
  const SCROLL_INTERVAL_MS = 700;
  const STABLE_LIMIT = 10;

  /** Map<username, account> */
  const captured = new Map();
  let stableTicks = 0;
  let lastSize = 0;

  function readCell(cell) {
    const link = cell.querySelector('a[role="link"][href^="/"]');
    const href = link?.getAttribute('href') ?? '';
    const username = href.split('/').filter(Boolean)[0];
    if (!username || username.includes('?') || username.startsWith('i')) return null;

    const ltrDivs = cell.querySelectorAll('div[dir="ltr"]');
    let displayName;
    if (ltrDivs.length > 0) {
      displayName = (ltrDivs[0].textContent ?? '').trim();
    }

    const verified = !!cell.querySelector('svg[data-testid$="verified"]');

    let bio;
    for (const div of ltrDivs) {
      const text = (div.textContent ?? '').trim();
      if (
        text &&
        text !== displayName &&
        !text.startsWith('@') &&
        text.length > 4 &&
        text.length < 400
      ) {
        bio = text;
        break;
      }
    }

    return { username, displayName, verified, bio };
  }

  function captureVisible() {
    const cells = document.querySelectorAll(CELL_SELECTOR);
    for (const cell of cells) {
      const data = readCell(cell);
      if (!data) continue;
      const existing = captured.get(data.username) ?? {};
      captured.set(data.username, { ...existing, ...data });
    }
  }

  function tick() {
    captureVisible();

    if (captured.size === lastSize) {
      stableTicks += 1;
    } else {
      stableTicks = 0;
      lastSize = captured.size;
    }

    if (stableTicks >= STABLE_LIMIT) {
      finish();
      return;
    }

    window.scrollBy(0, Math.max(window.innerHeight * 0.9, 600));
    setTimeout(tick, SCROLL_INTERVAL_MS);
  }

  function finish() {
    const accounts = Array.from(captured.values()).map((c) => {
      const account = {
        id: c.username,
        username: c.username,
        relationship: isFollowers ? { followsMe: true } : { followedByMe: true },
        source: 'dom',
        capturedAt: now,
      };
      if (c.displayName) account.displayName = c.displayName;
      if (c.bio) account.bio = c.bio;
      if (c.verified === true) account.verified = true;
      return account;
    });

    const json = JSON.stringify(accounts, null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `xray-${list}-${now.slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);

    console.log(
      `[xray-capture] Done. Captured ${accounts.length} ${list}. JSON download triggered.`,
    );
  }

  console.log(
    `[xray-capture] Starting capture of ${list}. Scrolling automatically — leave the tab open.`,
  );
  tick();
})();
