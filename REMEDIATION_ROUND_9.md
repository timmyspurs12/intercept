# INTERCEPT//01 — Round 9 Remediation: Playwright Debug-Hook Serialisation

**Scope:** test-harness fix in `e2e/smoke.spec.ts` only. **No application
code changed** (`ANY_KEY_DOWN` keyboard fix from Round 8 untouched, as is
all game logic). **No commits, pushes, merges, or deployments.** Round 9
changes are uncommitted in the working tree on top of Round 8 commit
`a60d5b0`.

---

## 1. Root cause

The first local 17-test Playwright run (Windows, Chromium launches
successfully there) produced **3 passes / 14 failures**, every failure:

```
TypeError: hook.getState is not a function
```

The passing three are exactly the tests that never call `debugState()`
(spectator empty, spectator populated, offline reload); the failing
fourteen are exactly those that reach it.

Defective Round 8 helper:

```ts
function hookOf(page: Page): Promise<InterceptHook> {
  return page.evaluate(() => {
    const hook = /* window.__intercept */;
    return hook;                       // the hook OBJECT, with methods
  });
}

async function debugState(page: Page): Promise<DebugState> {
  const hook = await hookOf(page);     // serialized plain object in Node
  return hook.getState();              // TypeError: methods don't survive
}
```

`page.evaluate()` serialises its return value across the browser→Node
boundary. Functions are not serialisable, so the returned hook lost
`getState`/`answerCorrect`/`answerWrong`. This is a **test-harness
defect only** — the application debug hook itself is fine, as proven by
the three passing tests and by every other hook call site (below), which
already invoked functions browser-side.

## 2. Exact correction (`e2e/smoke.spec.ts` only, +6/−7 lines)

`hookOf()` is removed; `debugState()` now invokes `getState()` **inside**
`page.evaluate()` and returns only the plain-data `DebugState`
(strings/numbers/null/nested plain objects and arrays — all serialisable):

```diff
-function hookOf(page: Page): Promise<InterceptHook> {
+async function debugState(page: Page): Promise<DebugState> {
+  // Invoke getState() INSIDE the browser: page.evaluate() serializes its
+  // return value across to Node, and callable methods (hook.getState)
+  // do not survive that boundary (Round 9). The returned DebugState is
+  // plain data (strings/numbers/null/arrays), which serializes safely.
   return page.evaluate(() => {
     const hook = (window as unknown as { __intercept?: InterceptHook }).__intercept;
     if (!hook) throw new Error('__intercept hook missing — load with ?test=1');
-    return hook;
+    return hook.getState();
   });
 }
-
-async function debugState(page: Page): Promise<DebugState> {
-  const hook = await hookOf(page);
-  return hook.getState();
-}
```

### Audit of every other debug-hook use (no change needed)

All remaining hook invocations already run **inside** `page.evaluate()` or
`page.waitForFunction()` callbacks (i.e. in the browser) and return only
booleans/plain data:

| Site (post-fix lines) | Context | Returns |
|---|---|---|
| `debugState` l.60 | `page.evaluate` | `DebugState` (plain data) |
| `waitForPhase` l.68, `waitScoreAbove` l.83 | `waitForFunction` predicates | boolean |
| Showing-phase wait l.244, S3 countdown wait l.397 | `waitForFunction` predicates | boolean |
| Tag-input test l.269 (`answerWrong()`) | `page.evaluate` | boolean |
| Reduced-motion test l.422 (`answerCorrect()`) | `page.evaluate` | boolean |

No test was weakened, skipped, deleted, or suppressed; all 17 tests and
their assertions are preserved verbatim. `git diff` confirms the only
modified file is `e2e/smoke.spec.ts`.

## 3. Test results (this sandbox)

```bash
npm run test                 # Test Files 7 passed (7) · Tests 78 passed (78)
npx tsc --noEmit             # clean
npm run build                # ✓ built (app unchanged → same assets;
                             #   precache intercept01-7a711e8e)
npx playwright test --list   # 17 tests discovered in 1 file
npm run test:e2e             # ✗ 17 failed — ALL at browser launch:
                             #   "browserType.launch: Executable doesn't
                             #    exist at ~/.cache/ms-playwright/
                             #    chromium_headless_shell-1181/…"
```

**Browser acceptance is NOT claimed.** Arena still cannot launch Chromium
(no executable; download `ECONNRESET` — unchanged since Round 1), so zero
assertions executed here and the Round 9 fix is not yet browser-proven in
this environment. The launch-failure `test-results/` artifacts from the
attempt were deleted after inspection.

## 4. Remaining blockers / next step

1. **Re-run locally (Windows) after receiving this change:**
   ```powershell
   npm run test:e2e
   ```
   Expected effect of this fix: the 14 `TypeError` failures disappear. The
   3 previously passing tests (spectator empty/populated, offline) are
   unaffected by the change.
2. **Possible newly-revealed failures:** because those 14 tests previously
   died at the first `debugState()` call, their later assertions (seeded
   keyboard rows, pointer coordinates, reduced-motion paths, full-loop
   tail) have still never executed end-to-end. If the local re-run exposes
   genuine failures there, they must be triaged and reported on their own
   evidence — application behaviour must not be bent to make them pass.
3. **Transfer:** Round 9 changes are uncommitted locally (per this round's
   restrictions). Getting them onto the Windows machine needs a further
   authorised commit/push to `arena/653fc27d-intercept` (same flow as
   Rounds 6/8) or manual file copy of `e2e/smoke.spec.ts`.
4. Carried-over blockers unchanged: physical touch/kiosk testing,
   `LICENSE` placeholder, WebStorm evidence, name clearance.

---

*Round 9 fix is complete and verified as far as this sandbox allows
(unit/type/build/list green; browser run blocked by the missing Chromium
executable, documented above without weakening any assertion).*
