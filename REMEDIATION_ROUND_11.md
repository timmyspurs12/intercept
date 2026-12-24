# INTERCEPT//01 — Round 11 Remediation: Production Offline Precache Matching

**Base commit:** `3721406d334748811a945d343c09c4c3dfab9a0c` ·
**Branch:** `arena/653fc27d-intercept`
**Changed this round:** `public/sw.js`, `e2e/smoke.spec.ts`, this report.
The uncommitted Round 10 documentation changes are preserved exactly as
they were (not touched this round). No commits/pushes/merges/deploys.

---

## 1. The reproduced offline failure

Production offline acceptance failed on a real browser. Cache Storage
contained both hashed assets, yet the offline reload showed unstyled
HTML and the application JS/CSS never loaded (so the game could not
start). The earlier Playwright offline test had passed because it only
asserted the title DOM existed — the shell HTML was served, masking the
asset failures.

## 2. Stored-request / Vary evidence

For both cached entries (`/assets/index-CCgF2XJZ.css`,
`/assets/index-LPfU6qMx.js`):

- Stored request header: `Origin: null`
- Stored response header: `Vary: Origin`
- Actual browser CSS request header: `Origin: http://localhost:4173`

## 3. Root cause

1. At install, `cache.addAll(PRECACHE_URLS)` fetches each URL from the
   service worker context. Those stored requests carry `Origin: null`,
   while the responses (as served) carry `Vary: Origin`.
2. The fetch handler served static assets with a plain
   `caches.match(request)` (pre-fix `public/sw.js:82`), i.e. default
   **Vary-aware** matching: for each header listed in `Vary`, the stored
   request's value must equal the incoming request's value.
3. Real asset requests carry the concrete `Origin:
   http://localhost:4173`, which ≠ stored `null` → **cache miss on every
   precached asset**, online and offline alike (online it was silently
   masked by the network fetch + runtime re-put path).
4. Offline, the miss fell through to `fetch(request)`, which rejects
   with no network. The navigation fallback still served the cached
   shell HTML — hence a title screen with no styles and no JS.

The precache itself was complete and atomic (Round 3/S2 intact); only
the *matching* of stored entries was broken.

## 4. Exact application correction (`public/sw.js` only)

```diff
+// Absolute URLs of the known precache entries, resolved against the
+// registration scope (Round 11). cache.addAll() stores these responses
+// with a request Origin of "null" while the stored responses carry
+// `Vary: Origin`; real asset requests instead carry the concrete Origin
+// (e.g. http://localhost:4173), so default Vary-aware matching misses
+// every precached asset offline. Matching with { ignoreVary: true } is
+// therefore used for these exact URLs only — they are the versioned,
+// immutable precache set, so ignoring Vary cannot serve a wrong variant.
+// Everything else keeps ordinary Vary-aware matching.
+const PRECACHE_URL_SET = new Set(
+  PRECACHE_URLS.map((url) => new URL(url, self.registration.scope).href),
+);
 ...
-    caches.match(request).then(
+    caches.match(request, matchOptions).then(
```
where `matchOptions = PRECACHE_URL_SET.has(url.href) ? { ignoreVary: true } : undefined`
in the static-asset branch only.

- **Exact precache URLs only:** membership is by absolute URL normalised
  against `self.registration.scope` (verified in Node for both
  `http://localhost:4173/` and a subpath scope — asset request hrefs
  match). Any other resource — including a precache URL with different
  query parameters — keeps default Vary-aware matching.
- **Preserved untouched:** atomic `cache.addAll` install + `skipWaiting`
  gating, content-hashed cache versioning (rebuild regenerates
  `intercept01-7a711e8e`; the URL list is unchanged so the name is
  unchanged and the existing cache is repopulated by the new worker),
  activate-time old-cache deletion + `clients.claim()`, navigation
  network-first with cached-shell fallback, runtime cache population on
  miss, and all game logic (no challenge/scoring/mechanics changes).

## 5. Test improvements (`e2e/smoke.spec.ts`, offline test strengthened)

The offline test now, in order:

1. Loads the production app online and waits for the SW to be **active
   and controlling the page** (`navigator.serviceWorker.controller`),
   not merely registered.
2. Asserts the **current precache contains hashed `.js` and `.css`**
   entries, and captures their stored `Vary` headers — asserting, when
   a Vary header is present, that it is the `Origin` vary from the
   failure evidence (focused regression evidence; if a server sends no
   Vary, the end-to-end asset assertions below still gate the outcome).
3. Goes offline, reloads, and requires **both hashed CSS and JS
   responses with HTTP 200 and `fromServiceWorker() === true`**
   (`waitForResponse` captured around the reload).
4. Verifies the app is **styled** (computed `body` background
   `rgb(11, 14, 17)` and `.kicker` colour `rgb(31, 224, 205)` — values
   that only exist if the hashed CSS loaded and applied).
5. Verifies **JS initialised** (Phaser canvas present in `#game-root`).
6. Verifies the **game starts offline** (Start click hides the title
   screen), with `setOffline(false)` restored in a `finally`.

All 17 tests and their assertions are preserved; this test supersets the
old title-only checks. Nothing is skipped or weakened.

## 6. Test execution results (this sandbox)

```bash
npm run test                  # 78/78 passed (7 files)
npx tsc --noEmit              # clean
npm run build                 # ✓ built; dist/sw.js contains the fix;
                              #   precache intercept01-7a711e8e, 5 URLs
npx playwright test --list    # 17 tests discovered
npm run test:e2e              # ✗ 17 failed at browser launch only:
                              #   "Executable doesn't exist at
                              #    ~/.cache/ms-playwright/
                              #    chromium_headless_shell-1181/…"
```

**Offline acceptance is NOT claimed as passed.** Arena still cannot
launch Chromium (no executable; CDN download `ECONNRESET`, unchanged
since Round 1), so zero browser assertions executed here. The user's
production evidence in §1–2 is the reproduced failure; the fix's
browser proof must come from the local Windows run:

```powershell
npm run test:e2e   # after transferring these uncommitted changes
```

Expected: the strengthened offline test passes with SW-served 200s for
both hashed assets; if it does not, the captured `Vary` values and
response statuses in the failure output will localise why.

## 7. Remaining blockers

1. **Browser proof pending a real machine** (above) — the only blocker
   for claiming offline acceptance. Note the strengthened test has never
   executed anywhere yet; it is type-checked and loadable (`--list`),
   but its first execution will be the local run.
2. **Transfer:** Round 11 changes are uncommitted (per this round's
   restrictions) alongside the preserved Round 10 doc changes. A future
   authorised commit/push of `public/sw.js` + `e2e/smoke.spec.ts` (and
   the Round 10 docs) is required for the Windows run.
3. Carried over, unchanged: physical touch/kiosk testing, `LICENSE`
   placeholder, WebStorm evidence, name clearance.

---

*Round 11 complete: root cause fixed narrowly in the service worker,
offline test replaced with asset-level proof assertions, unit/type/
build verification green, browser acceptance explicitly pending local
execution.*
