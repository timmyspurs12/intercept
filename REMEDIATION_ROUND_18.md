# Round 18 — Persistent Player Identity & Personal Bests

## Summary

Implemented local, tag-based player identity on top of the existing
leaderboard storage. The 3-character tag entered on the results screen
is now recognised across sessions on the same device/browser: each
distinct normalized tag keeps exactly **one** persistent record — that
player's personal best. A new run replaces the record only when its
score is **strictly higher**; an equal or lower score retains the
previous record whole (metrics, timestamp and run ID). The displayed
leaderboard still shows only the top 10, but persistent storage now
retains **every** distinct player's record — falling outside the
displayed top 10 never evicts or forgets a player.

This is local browser/device identity only: no account, password,
server storage, secure authentication, or cross-device
synchronisation exists or is claimed. Clearing browser/site storage
removes all local records.

Base: `ed7b3bddebee898f1b2f926fc722673f155d613e`
(`feat: add first-run interactive tutorial`, Round 17) on
`arena/653fc27d-intercept`. Not committed/pushed in this round.

## Data behaviour

- **Storage key and schema unchanged:** `intercept01.leaderboard.v1`,
  a JSON array of the existing `LeaderboardEntry` shape. No migration
  to a new key, no data destroyed.
- **Persistent records vs displayed board are now distinct:**
  - Storage adapters (`load()`/`save()`) carry the *full* record set —
    one per normalized tag, sorted by the existing comparator, never
    truncated on save or load. Previously both truncated to 10, which
    silently discarded lower-ranked players.
  - `loadLeaderboard()` remains the display view: top 10 of the full
    set, existing ordering/tie-breaks byte-for-byte unchanged
    (score → accuracy → correct count → best streak → earlier
    submission → tag → run ID; median response time still not an
    ordering key).
  - New `loadPlayerRecords()` exposes the full persistent set.
- **Upsert rule** (`upsertPersonalBest()`, used by
  `addEntryWithResult()`): tags are normalized with the existing
  `sanitizeTag()` rules (uppercase, A–Z/0–9 only, max 3 chars).
  - New tag → `registered`, record created.
  - Strictly higher score → `updated`, complete new record replaces
    the old (all metrics from the new run).
  - Equal or lower score → `retained`, previous record kept whole.
  - Different tags never interact.
- **`insertEntry()` was redefined** from "append + truncate to 10" to
  the pure personal-best upsert returning the full record set; its one
  superseded unit test was rewritten to the Round 18 semantics (the
  display truncation it used to assert is now covered via
  `sortEntries()`/`loadLeaderboard()` assertions). Persisting an
  `insertEntry()` result can no longer lose players below the cut.
- **Honest persistence reporting preserved and extended:**
  `addEntryWithResult()` returns `persisted`, `outcome`
  (`registered|updated|retained`), `previousEntry` and `savedEntry`
  alongside the display board (`entries`) and full `records`. When
  storage writes fail (quota/security/unavailable), `persisted=false`
  and the UI shows the failure message — never a personal-best success
  outcome. A pure upsert with a tag that is invalid after sanitization
  throws `TypeError` instead of storing garbage (the UI path builds
  entries via `entryFromRun()`, which already rejects invalid tags).

## Legacy-data handling (v1 compatibility)

Existing saved v1 arrays remain readable under the same key:

- On `load()`, entries are validated as before (malformed entries
  dropped, corrupt JSON still loads as empty, never throws), then
  **deduplicated by normalized tag, retaining each tag's
  highest-scoring record** (score ties resolve via the existing
  comparator, so the survivor is deterministic). Other distinct
  players are preserved.
- Records previously truncated away by the old save path cannot be
  recovered (they were never written); any records beyond 10 that *are*
  present in an existing file are now preserved instead of being
  truncated on read.
- The next save rewrites storage healed: one record per tag, all
  distinct players retained, same key/shape. No user data is deleted
  by the upgrade itself.

## Result-screen feedback

`personalBestMessage()` produces the exact outcome lines, shown in the
saved-note (and toast) only when persistence succeeded:

- New tag: `Player registered — personal best saved.`
- Higher score: `New personal best! Your record has been updated.`
- Equal/lower: `Personal best remains [score]. This run did not beat it.`
- Storage failure: existing honest error (`Could not save on this
  device — storage unavailable. Score not saved.`), form stays enabled
  for retry/skip. No success claim is ever shown on failure.

On a retained outcome the highlighted board row is the *previous*
best's run ID; on registered/updated it is the new run. Added the
explanatory note under the tag field — "Use the same 3-character tag
each session to track your personal best on this device." — wired into
the input's `aria-describedby`. Existing validation, focus handling,
skip flow and idle behaviour are unchanged. A tag appears at most
once on the board.

## Tests

### Unit (`src/logic/leaderboard.test.ts`, +13 tests, 95 total)

New `personal bests` describe covering: new-tag registration and
persistence (exact JSON in the fake backing store); strictly-higher
replacement with complete new metrics; lower-score retention whole;
equal-score retention even with otherwise better metrics; separate
tags; consistent tag normalization (`ace`/`AcE`/`a!c!e` → one `ACE`
record); legacy duplicate-tag dedupe retaining the highest record
plus on-save healing of the stored JSON; a 12-player set proving
off-board players remain in persistent storage (raw stored JSON
length 12) while the display stays at 10; an off-board player still
recognised (lower retained, higher updated, reaches #1); personal
best preserved across a fresh storage instance (new session);
storage failure (quota on setItem with seeded data, and fully
unavailable storage) reporting `persisted=false` with stored data
untouched; existing ordering/tie-breaks preserved for PB records;
invalid-tag upsert rejection. All pre-existing ordering, storage,
corruption and honest-persistence tests remain (one insertEntry
truncation test rewritten to the new semantics, as above).

### E2E (`e2e/smoke.spec.ts`, +5 tests, 33 total)

New `personal best:` tests drive the real save flow (play a run to
results → enter tag → save) with prior records seeded into the real
`intercept01.leaderboard.v1` key:

1. New tag: registration message, tag-form note shown, separate
   seeded tag (`XYZ`) unaffected, one `ACE` row, persists after reload.
2. Higher score (seed 50): update message, stored record becomes the
   run's score/metrics, single row.
3. Lower score (seed 999999): remains-message, stored record and board
   row still the seeded metrics (50%, 10/20), single row.
4. Equal score: seeds the exact achieved score as the prior best,
   remains-message, seeded record retained whole.
5. Outside top 10: 12 seeded players, `ACE` seeded last at 50; a
   better run still updates its stored record (recognised off-board),
   board still lists exactly 10 without `ACE`, all 12 records persist
   across reload.

Run scores are deterministic in direction: one correct call scores
≥100, so seeds at 50 (must lose) and 999999 (must win) cannot flip.
The full-booth-loop test's save assertion was updated from `Saved` to
the new exact registration message (stronger, exact-text check).
No existing assertion was weakened, skipped, or deleted.

### Results (this environment)

| Check | Result |
| --- | --- |
| `npm run test` | **95/95 passed** (8 files) |
| `npx tsc --noEmit` | clean |
| `npm run build` | pass |
| `npx playwright test --list` | 33 tests |
| Targeted `personal best:` E2E | **5/5 passed** |
| `CI=1 npm run test:e2e` | **33/33 passed** (5.9m) |

Browser caveat (same as Rounds 14–17): this sandbox cannot download
Playwright's bundled Chromium 139, so E2E ran via the ephemeral
sparticuz workaround — Chromium **138.0.7204.0** at `/tmp/chromium`
symlinked into the Playwright rev-1181 paths with
`LD_LIBRARY_PATH=/tmp/al2023/lib`. Results are Chromium 138, not the
139.0.7258.5 used for Round 17's local acceptance; a local
Windows/Chromium 139 rerun of the new tests is still recommended
before release. No repo files were changed for the workaround.

## Documentation

- `README.md`: new "Player tags & personal bests" section (how tags
  identify a player, the strictly-higher update rule, top-10 display
  vs full retention, local-only storage, clearing storage removes
  records, no cross-device/server synchronisation, tag is not secure
  authentication).
- This report.

No playtest records, the Round 10 CSV, unrelated Round 10 protocol
material, or `.idea/` were modified.

## Changed files

- `src/logic/leaderboard.ts` — dedupe-by-tag, pure upsert + outcomes,
  full-record persistence in both adapters, `loadPlayerRecords()`,
  display-only truncation in `loadLeaderboard()`, outcome messages.
- `src/logic/leaderboard.test.ts` — rewritten insertEntry test + 13
  personal-best tests.
- `src/main.ts` — save flow reports the outcome message / honest
  failure; highlight follows `savedEntry`.
- `index.html` — tag-form note + `aria-describedby` wiring.
- `src/style.css` — `.tag-form__note` styling.
- `e2e/smoke.spec.ts` — updated full-loop save assertion + 5
  personal-best E2E tests/helpers.
- `README.md` — player tags & personal bests documentation.
- `REMEDIATION_ROUND_18.md` — this report (new).

Untouched (verified empty diffs): gameplay/scoring/challenge logic,
Phaser movement/rendering, tutorial, service worker/PWA config,
build/test configuration, dependencies. Pre-existing unstaged Round
10 changes (`PLAYTEST_LOG_TEMPLATE.csv`, `PLAYTEST_PROTOCOL.md`
remainder) and preserved untracked artifacts remain exactly as found.

## Known limitations / untested behaviour

- Identity is whatever 3 characters are typed on this device: there
  is no verification that the same human owns a tag, so on a shared
  booth device another person entering the same tag plays against
  that tag's best. This is inherent to the local-only design and is
  documented as such.
- Records evicted by the *old* truncate-on-save behaviour in existing
  browser profiles are unrecoverable; only data still present in the
  v1 file is healed/deduped.
- Storage-full behaviour is unit-tested (failure reported, stored
  data untouched); no browser test forces a quota failure through the
  UI, and the growing record set is bounded only by browser storage —
  by design (no silent eviction), a pathological number of distinct
  tags will eventually surface as an honest save failure.
- E2E ran on Chromium 138 in this sandbox (see caveat above); local
  Chromium 139 acceptance rerun pending.
- Cross-tab display updates (`storage` event → re-render) inherit the
  new behaviour automatically since they re-read through
  `loadLeaderboard()`; no dedicated cross-tab PB test was added.
