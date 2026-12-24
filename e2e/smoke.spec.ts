import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';

/**
 * Browser smoke tests for the full booth loop. The game exposes a tiny
 * state hook (`window.__intercept`) only when loaded with `?test=1`
 * (or in dev builds), which lets the test answer calls via real keyboard
 * presses against a known challenge instead of guessing pixels.
 *
 * Round 7 triage found the Phaser keyboard subscription used the
 * per-key prefix event (KEY_DOWN = 'keydown-') instead of the generic
 * ANY_KEY_DOWN ('keydown'), so no keyboard call ever fired. Round 8 adds
 * dedicated keyboard regression tests (all 16 keys via seeded runs,
 * repeat guards, phase guards, tag-input guard, pointer/touch paths).
 */

const KEYS = '1234qwerasdfzxcv';

/** Pressed key per node — mixed case so both cases are exercised (Round 8). */
const PRESS_KEYS = [
  '1', '2', '3', '4',
  'Q', 'w', 'E', 'r',
  'A', 's', 'D', 'f',
  'Z', 'x', 'C', 'v',
];

/**
 * Deterministic run seeds whose FIRST challenge answer is the given node
 * (node index → seed), found by simulating production challenge
 * generation. Tests stub Date.now/Math.random so main.newSeed()
 * (= Date.now() ^ random, main.ts:72) yields exactly these seeds.
 */
const SEED_FOR_NODE: Record<number, number> = {
  0: 11, 1: 9, 2: 7, 3: 39,
  4: 2, 5: 36, 6: 18, 7: 84,
  8: 6, 9: 5, 10: 1, 11: 3,
  12: 4, 13: 29, 14: 27, 15: 24,
};

interface LayoutDebug {
  mode: string;
  width: number;
  height: number;
  cell: number;
  gap: number;
  gridX: number;
  gridY: number;
  gridSize: number;
  cells: Array<{ x: number; y: number }>;
}

interface DebugState {
  phase: string;
  score: number;
  integrity: number;
  challenge: { answer: number } | null;
  layout: LayoutDebug;
}

interface InterceptHook {
  getState: () => DebugState;
  answerCorrect: () => boolean;
  answerWrong: () => boolean;
}

/**
 * Tutorial test setup (Round 17): the app auto-opens the tutorial on
 * first visit (no recorded outcome). ALL pre-existing gameplay tests
 * run against the default `page` fixture, so mark the tutorial
 * completed before navigation to keep them testing gameplay only.
 * Dedicated tutorial tests below bypass this by using fresh browser
 * contexts (this beforeEach only touches the default page), so the
 * first-visit behaviour itself is genuinely tested — tutorial
 * behaviour is never disabled in the app under test conditions.
 */
const TUTORIAL_FLAG_KEY = 'intercept01.tutorial.completed.v1';

async function markTutorialCompleted(page: Page): Promise<void> {
  await page.addInitScript((key: string) => {
    try {
      localStorage.setItem(key, JSON.stringify({ v: 1, status: 'completed' }));
    } catch {
      // storage unavailable — app falls back to in-memory state
    }
  }, TUTORIAL_FLAG_KEY);
}

test.beforeEach(async ({ page }) => {
  await markTutorialCompleted(page);
});

async function debugState(page: Page): Promise<DebugState> {
  // Invoke getState() INSIDE the browser: page.evaluate() serializes its
  // return value across to Node, and callable methods (hook.getState)
  // do not survive that boundary (Round 9). The returned DebugState is
  // plain data (strings/numbers/null/arrays), which serializes safely.
  return page.evaluate(() => {
    const hook = (window as unknown as { __intercept?: InterceptHook }).__intercept;
    if (!hook) throw new Error('__intercept hook missing — load with ?test=1');
    return hook.getState();
  });
}

async function waitForPhase(page: Page, phase: string): Promise<void> {
  await page.waitForFunction(
    (want: string) =>
      (window as unknown as { __intercept?: InterceptHook }).__intercept
        ?.getState().phase === want,
    phase,
    { timeout: 20_000, polling: 100 },
  );
}

async function waitForDeciding(page: Page): Promise<DebugState> {
  await waitForPhase(page, 'deciding');
  return debugState(page);
}

async function waitScoreAbove(page: Page, prevScore: number): Promise<void> {
  await page.waitForFunction(
    (prev: number) =>
      ((window as unknown as { __intercept?: InterceptHook }).__intercept
        ?.getState()?.score ?? 0) > prev,
    prevScore,
    { timeout: 10_000, polling: 100 },
  );
}

async function pressNode(page: Page, node: number): Promise<void> {
  const key = KEYS.charAt(node);
  if (!key) throw new Error(`No key mapped for node ${node}`);
  await page.keyboard.press(key);
}

/** Install the seed stub: while __interceptSeed is set, newSeed() = that seed. */
async function installSeedStub(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as {
      __interceptSeed?: number | null;
      __realDateNow?: () => number;
      __realRandom?: () => number;
    };
    w.__realDateNow = Date.now;
    w.__realRandom = Math.random;
    w.__interceptSeed = null;
    Date.now = () => w.__interceptSeed ?? (w.__realDateNow as () => number)();
    Math.random = () => (w.__interceptSeed !== null ? 0 : (w.__realRandom as () => number)());
  });
}

async function setRunSeed(page: Page, seed: number | null): Promise<void> {
  await page.evaluate((s: number | null) => {
    (window as unknown as { __interceptSeed?: number | null }).__interceptSeed = s;
  }, seed);
}

/** Live responsive layout from the debug hook (logical canvas coords). */
async function debugLayout(page: Page): Promise<LayoutDebug> {
  return (await debugState(page)).layout;
}

/**
 * Canvas point for a node, from the LIVE layout (GameScene cells in
 * logical canvas coordinates, mapped through the canvas CSS box).
 * Works at any viewport: landscape reproduces the old 960x640 FIT
 * geometry, portrait uses the dedicated portrait arrangement.
 */
async function nodePoint(page: Page, node: number): Promise<{ x: number; y: number }> {
  const box = await page.locator('canvas').first().boundingBox();
  if (!box) throw new Error('canvas bounding box not found');
  const layout = await debugLayout(page);
  return nodeClientPoint(box, layout, node);
}

async function clickNode(page: Page, node: number): Promise<void> {
  const p = await nodePoint(page, node);
  await page.mouse.click(p.x, p.y);
}

/**
 * Pure grid→client coordinate math for a pre-measured canvas box +
 * pre-fetched live layout (Rounds 15/16). Lets pointer tests measure
 * both BEFORE starting a run and then click/tap immediately when the
 * deciding phase is detected, instead of spending deciding-window
 * time on boundingBox()/getState() round trips afterwards.
 */
function nodeClientPoint(
  box: { x: number; y: number; width: number; height: number },
  layout: LayoutDebug,
  node: number,
): { x: number; y: number } {
  const c = layout.cells[node];
  if (!c) throw new Error(`No layout cell for node ${node}`);
  return {
    x: box.x + (c.x / layout.width) * box.width,
    y: box.y + (c.y / layout.height) * box.height,
  };
}

// --------------------------------------------------------------------- loop

test('full booth loop: start, correct call, misses, results, save, persisted board', async ({
  page,
}) => {
  await page.goto('/?test=1');
  await expect(page.locator('#screen-title')).toBeVisible();
  await expect(page.locator('#btn-start')).toBeVisible();

  await page.locator('#btn-start').click();

  // 1) Answer the first call correctly using the keyboard mapping.
  const first = await waitForDeciding(page);
  expect(first.challenge).not.toBeNull();
  await pressNode(page, first.challenge?.answer as number);
  await waitScoreAbove(page, 0);

  // 2) Miss three calls: integrity reaches zero and results appear.
  for (let miss = 0; miss < 3; miss++) {
    const state = await waitForDeciding(page);
    const wrongNode = ((state.challenge?.answer as number) + 1) % 16;
    await pressNode(page, wrongNode);
  }
  await expect(page.locator('#screen-results')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('#results-score')).not.toHaveText('0');
  await expect(page.locator('#stat-correct')).toHaveText(/^\d+\/\d+$/);

  // 3) Save a tag and see it on the board.
  await page.locator('#tag-input').fill('ace');
  await expect(page.locator('#btn-save')).toBeEnabled();
  await page.locator('#btn-save').click();
  // Round 18: a first save for a tag reports registration explicitly.
  await expect(page.locator('#saved-note')).toContainText(
    'Player registered — personal best saved.',
  );

  await page.locator('#btn-results-board').click();
  await expect(page.locator('#board-list')).toContainText('ACE');

  // 4) The score persists after a full reload (localStorage).
  await page.reload();
  await expect(page.locator('#btn-board')).toBeVisible();
  await page.locator('#btn-board').click();
  await expect(page.locator('#board-list')).toContainText('ACE');
});

// ------------------------------------------- personal bests (Round 18)

/**
 * Personal-best E2E helpers. Each test plays a real run to the results
 * screen (one correct call, then three misses — the same pattern as
 * the full booth loop) and saves through the actual tag form. Prior
 * player records are seeded into the real localStorage key
 * (`intercept01.leaderboard.v1`) with the production entry shape, the
 * same seeding approach as the spectator tests below. Run scores from
 * one correct call are >= 100 (100 base + non-negative speed bonus),
 * so seeds at 50 (must lose) and 999999 (must win) are deterministic;
 * the equal-score test seeds the exact achieved score mid-results.
 */
interface StoredEntry {
  tag: string;
  score: number;
  accuracy: number;
  medianResponseMs: number | null;
  bestStreak: number;
  correct: number;
  attempts: number;
  endedAt: string;
  runId: string;
}

function seedEntry(overrides: Partial<StoredEntry>): StoredEntry {
  return {
    tag: 'ACE',
    score: 1000,
    accuracy: 0.5,
    medianResponseMs: 800,
    bestStreak: 5,
    correct: 10,
    attempts: 20,
    endedAt: '2026-12-19T12:00:00.000Z',
    runId: 'seed-run',
    ...overrides,
  };
}

async function seedLeaderboard(page: Page, entries: StoredEntry[]): Promise<void> {
  await page.evaluate((seeded: StoredEntry[]) => {
    localStorage.setItem('intercept01.leaderboard.v1', JSON.stringify(seeded));
  }, entries);
  await page.reload();
  await expect(page.locator('#btn-start')).toBeVisible();
}

async function storedRecords(page: Page): Promise<StoredEntry[]> {
  return page.evaluate(() => {
    const raw = localStorage.getItem('intercept01.leaderboard.v1');
    return (raw ? JSON.parse(raw) : []) as StoredEntry[];
  });
}

async function playToResults(page: Page): Promise<number> {
  await page.locator('#btn-start').click();
  const first = await waitForDeciding(page);
  await pressNode(page, first.challenge?.answer as number);
  await waitScoreAbove(page, 0);
  for (let miss = 0; miss < 3; miss++) {
    const state = await waitForDeciding(page);
    await pressNode(page, ((state.challenge?.answer as number) + 1) % 16);
  }
  await expect(page.locator('#screen-results')).toBeVisible({ timeout: 15_000 });
  return Number(await page.locator('#results-score').textContent());
}

async function saveTag(page: Page, tag: string): Promise<void> {
  await page.locator('#tag-input').fill(tag);
  await expect(page.locator('#btn-save')).toBeEnabled();
  await page.locator('#btn-save').click();
}

test('personal best: new tag registration feedback, separate tags, survives reload', async ({
  page,
}) => {
  await page.goto('/?test=1');
  await seedLeaderboard(page, [seedEntry({ tag: 'XYZ', score: 5000, runId: 'seed-xyz' })]);

  const score = await playToResults(page);
  expect(score).toBeGreaterThan(0);
  await expect(page.locator('#tag-form-note')).toContainText(
    'Use the same 3-character tag each session to track your personal best on this device.',
  );

  await saveTag(page, 'ace');
  await expect(page.locator('#saved-note')).toContainText(
    'Player registered — personal best saved.',
  );

  await page.locator('#btn-results-board').click();
  await expect(page.locator('#board-list')).toContainText('XYZ');
  const aceRows = page.locator('#board-list li', { hasText: 'ACE' });
  await expect(aceRows).toHaveCount(1);
  await expect(aceRows).toContainText(String(score));

  await page.reload();
  await expect(page.locator('#btn-board')).toBeVisible();
  await page.locator('#btn-board').click();
  await expect(page.locator('#board-list li', { hasText: 'ACE' })).toContainText(String(score));
});

test('personal best: higher score with same tag updates the record', async ({ page }) => {
  await page.goto('/?test=1');
  await seedLeaderboard(page, [
    seedEntry({ tag: 'ACE', score: 50, accuracy: 1, runId: 'seed-ace-low' }),
  ]);

  const score = await playToResults(page);
  expect(score).toBeGreaterThan(50);
  await saveTag(page, 'ACE');
  await expect(page.locator('#saved-note')).toContainText(
    'New personal best! Your record has been updated.',
  );

  const stored = await storedRecords(page);
  expect(stored).toHaveLength(1);
  expect(stored[0]).toMatchObject({ tag: 'ACE', score, accuracy: 0.25 });
  expect(stored[0]?.runId).not.toBe('seed-ace-low');

  await page.locator('#btn-results-board').click();
  const aceRows = page.locator('#board-list li', { hasText: 'ACE' });
  await expect(aceRows).toHaveCount(1);
  await expect(aceRows).toContainText(String(score));
});

test('personal best: lower score preserves the existing best whole', async ({ page }) => {
  await page.goto('/?test=1');
  await seedLeaderboard(page, [
    seedEntry({ tag: 'ACE', score: 999999, runId: 'seed-ace-best' }),
  ]);

  const score = await playToResults(page);
  expect(score).toBeLessThan(999999);
  await saveTag(page, 'ACE');
  await expect(page.locator('#saved-note')).toContainText(
    'Personal best remains 999999. This run did not beat it.',
  );

  const stored = await storedRecords(page);
  expect(stored).toHaveLength(1);
  expect(stored[0]).toMatchObject({ tag: 'ACE', score: 999999, runId: 'seed-ace-best' });

  await page.locator('#btn-results-board').click();
  const aceRows = page.locator('#board-list li', { hasText: 'ACE' });
  await expect(aceRows).toHaveCount(1);
  // Seeded metrics (50% accuracy, 10/20) prove the whole prior record
  // was retained, not overwritten by this run's 25% / 1/4.
  await expect(aceRows).toContainText('999999');
  await expect(aceRows).toContainText('50%');
  await expect(aceRows).toContainText('10/20');
});

test('personal best: equal score preserves the existing best whole', async ({ page }) => {
  await page.goto('/?test=1');
  await expect(page.locator('#btn-start')).toBeVisible();

  const score = await playToResults(page);
  // Seed the exact achieved score as this tag's prior best (another
  // session's record), then save this run through the real form.
  await page.evaluate((seeded: StoredEntry) => {
    localStorage.setItem('intercept01.leaderboard.v1', JSON.stringify([seeded]));
  }, seedEntry({ tag: 'ACE', score, runId: 'seeded-equal' }));

  await saveTag(page, 'ACE');
  await expect(page.locator('#saved-note')).toContainText(
    `Personal best remains ${score}. This run did not beat it.`,
  );

  const stored = await storedRecords(page);
  expect(stored).toHaveLength(1);
  expect(stored[0]).toMatchObject({ tag: 'ACE', score, runId: 'seeded-equal' });

  await page.locator('#btn-results-board').click();
  const aceRows = page.locator('#board-list li', { hasText: 'ACE' });
  await expect(aceRows).toHaveCount(1);
  await expect(aceRows).toContainText('50%');
  await expect(aceRows).toContainText('10/20');
});

test('personal best: player outside the visible top 10 remains stored and recognisable', async ({
  page,
}) => {
  await page.goto('/?test=1');
  const others = Array.from({ length: 11 }, (_, i) =>
    seedEntry({
      tag: `P${String(i).padStart(2, '0')}`,
      score: 5000 - i * 100,
      runId: `seed-p${i}`,
    }),
  );
  await seedLeaderboard(page, [
    ...others,
    seedEntry({ tag: 'ACE', score: 50, runId: 'seed-ace-outside' }),
  ]);

  const score = await playToResults(page);
  expect(score).toBeGreaterThan(50);
  expect(score).toBeLessThan(4000);
  await saveTag(page, 'ACE');
  // ACE was ranked 12th (off the displayed board) yet still recognised:
  // only a strictly higher score updates its stored record.
  await expect(page.locator('#saved-note')).toContainText(
    'New personal best! Your record has been updated.',
  );

  const stored = await storedRecords(page);
  expect(stored).toHaveLength(12);
  expect(stored.find((e) => e.tag === 'ACE')).toMatchObject({ tag: 'ACE', score });
  expect(stored.find((e) => e.tag === 'ACE')?.runId).not.toBe('seed-ace-outside');

  // Display still shows only the top 10, and ACE (score < 4000) is not
  // among them — but its record persists across a reload regardless.
  await page.locator('#btn-results-board').click();
  await expect(page.locator('#board-list li')).toHaveCount(10);
  await expect(page.locator('#board-list')).not.toContainText('ACE');
  await page.reload();
  const afterReload = await storedRecords(page);
  expect(afterReload.find((e) => e.tag === 'ACE')).toMatchObject({ tag: 'ACE', score });
});

// ------------------------------------------------------- keyboard (Round 8)

for (const rowStart of [0, 4, 8, 12]) {
  test(`keyboard: mapped keys for nodes ${rowStart}–${rowStart + 3} answer correctly (real key delivery)`, async ({
    page,
  }) => {
    await installSeedStub(page);
    await page.goto('/?test=1');
    await expect(page.locator('#btn-start')).toBeVisible();

    for (let node = rowStart; node < rowStart + 4; node++) {
      const seed = SEED_FOR_NODE[node];
      if (seed === undefined) throw new Error(`No seed for node ${node}`);
      await setRunSeed(page, seed);
      await page.locator('#btn-start').click();
      const deciding = await waitForDeciding(page);
      await setRunSeed(page, null);
      // Seed sanity: the stub must have produced this node's challenge.
      expect(deciding.challenge?.answer).toBe(node);
      // Real browser key event (mixed case by row) must score.
      await page.keyboard.press(PRESS_KEYS[node] as string);
      await waitScoreAbove(page, 0);
      // Abort back to title and repeat for the next node.
      await page.keyboard.press('Escape');
      await expect(page.locator('#btn-start')).toBeVisible({ timeout: 10_000 });
    }
  });
}

test('keyboard: repeated keydown events are ignored (auto-repeat guard)', async ({ page }) => {
  await page.goto('/?test=1');
  await page.locator('#btn-start').click();
  const deciding = await waitForDeciding(page);
  const answer = deciding.challenge?.answer as number;
  const key = KEYS.charAt(answer);

  // A genuine auto-repeat-shaped keydown delivered to the page during
  // deciding: the handler's repeat guard must ignore it (no score, still
  // deciding, same challenge), then a real press of the same key must
  // score. Dispatch and state read happen in ONE evaluate with NO fixed
  // wait: Phaser's KeyboardManager queues the DOM event and processes it
  // synchronously during dispatch (MANAGER_PROCESS -> KeyboardPlugin
  // update -> ANY_KEY_DOWN -> repeat guard), so a sleep only burns the
  // real-time deciding window and flakes under scheduling delays
  // (Chromium 139 local acceptance). No matching synthetic keyup is
  // needed: the game registers no addKey() captures (generic listener
  // only), so the plugin keeps no per-key down-state to clear — and the
  // synthetic event's keyCode is 0, mapping to no Key object anyway.
  const afterRepeat = await page.evaluate((k: string) => {
    window.dispatchEvent(
      new KeyboardEvent('keydown', { key: k, repeat: true, bubbles: true, cancelable: true }),
    );
    const hook = (window as unknown as { __intercept?: InterceptHook }).__intercept;
    if (!hook) throw new Error('__intercept hook missing — load with ?test=1');
    return hook.getState();
  }, key);
  expect(afterRepeat.score).toBe(0);
  expect(afterRepeat.phase).toBe('deciding');
  expect(afterRepeat.challenge?.answer).toBe(answer);

  await page.keyboard.press(key);
  await waitScoreAbove(page, 0);
});

test('keyboard: presses outside the deciding phase do not score', async ({ page }) => {
  await page.goto('/?test=1');
  // Attract phase: a mapped key must do nothing.
  await page.keyboard.press('1');
  await page.waitForTimeout(300);
  let state = await debugState(page);
  expect(state.phase).toBe('attract');
  expect(state.score).toBe(0);

  await page.locator('#btn-start').click();
  // Showing phase: pressing the correct node's key early must not consume
  // the challenge or score.
  await page.waitForFunction(
    () =>
      (window as unknown as { __intercept?: InterceptHook }).__intercept
        ?.getState().phase === 'showing',
    undefined,
    { timeout: 20_000, polling: 50 },
  );
  const showing = await debugState(page);
  await pressNode(page, showing.challenge?.answer as number);
  await page.waitForTimeout(350);
  state = await debugState(page);
  expect(state.score).toBe(0);
  expect(state.integrity).toBe(3);

  // The same challenge still scores when answered during deciding.
  const deciding = await waitForDeciding(page);
  await pressNode(page, deciding.challenge?.answer as number);
  await waitScoreAbove(page, 0);
});

test('keyboard: typing into the tag input does not trigger game answers', async ({ page }) => {
  await page.goto('/?test=1');
  await page.locator('#btn-start').click();
  // End the run quickly via the debug hook (3 wrong calls).
  for (let miss = 0; miss < 3; miss++) {
    await waitForDeciding(page);
    const ok = await page.evaluate(() => {
      const hook = (window as unknown as { __intercept?: InterceptHook }).__intercept;
      return hook ? hook.answerWrong() : false;
    });
    expect(ok).toBe(true);
  }
  await expect(page.locator('#screen-results')).toBeVisible({ timeout: 15_000 });
  const before = await debugState(page);

  // Node keys typed while the tag input is focused enter the tag only.
  await page.locator('#tag-input').focus();
  await page.keyboard.type('qwas');
  await expect(page.locator('#tag-input')).toHaveValue('QWA');

  const after = await debugState(page);
  expect(after.score).toBe(before.score);
  expect(after.phase).not.toBe('deciding');
});

test('pointer: mouse click on the correct node still scores', async ({ page }) => {
  await page.goto('/?test=1');
  // Round 16 (mirrors the Round 15 touchscreen fix): precompute the
  // canvas box BEFORE starting so the click lands immediately after
  // the deciding phase is detected. clickNode() used to spend a
  // boundingBox() round trip inside the 2.8s deciding window, which
  // on the local Chromium 139 runner timed out waitScoreAbove().
  const box = await page.locator('canvas').first().boundingBox();
  if (!box) throw new Error('canvas bounding box not found');
  const layout = await debugLayout(page);
  await page.locator('#btn-start').click();
  const deciding = await waitForDeciding(page);
  const p = nodeClientPoint(box, layout, deciding.challenge?.answer as number);
  await page.mouse.click(p.x, p.y);
  await waitScoreAbove(page, 0);
});

test('pointer: touchscreen tap on the correct node still scores', async ({ browser }) => {
  const context = await browser.newContext({
    hasTouch: true,
    viewport: { width: 1280, height: 800 },
  });
  try {
    const page = await context.newPage();
    // Own context → no beforeEach marker; seed completed tutorial
    // so the first-visit auto-open does not cover the Start button.
    await markTutorialCompleted(page);
    await page.goto('http://127.0.0.1:4173/?test=1');
    // Round 15: measure the canvas box BEFORE starting, and tap
    // immediately after the deciding phase is detected. tryAnswer()
    // only scores while phase==='deciding' (2.8s window); the old
    // flow inserted a boundingBox() round trip between detection and
    // tap, which on a slow runner can push the tap past the window
    // (the same latency class as the Round 14 toast trace). The
    // canvas box + live layout are stable for the fixed viewport;
    // the point math mirrors nodePoint() (layout cells via the
    // canvas CSS box, valid in both landscape and portrait).
    const box = await page.locator('canvas').first().boundingBox();
    if (!box) throw new Error('canvas bounding box not found');
    const layout = await debugLayout(page);
    await page.locator('#btn-start').click();
    const deciding = await waitForDeciding(page);
    const p = nodeClientPoint(box, layout, deciding.challenge?.answer as number);
    await page.touchscreen.tap(p.x, p.y);
    await waitScoreAbove(page, 0);
  } finally {
    await context.close();
  }
});

// ---------------------------------------------------------------- spectator

test('spectator leaderboard: empty state renders message and zero rows', async ({ page }) => {
  await page.goto('/#/leaderboard');
  await expect(page.locator('#screen-spectator')).toBeVisible();
  await expect(page.locator('#spectator-empty')).toBeVisible();
  await expect(page.locator('#spectator-empty')).toContainText('No scores yet');
  await expect(page.locator('#spectator-list li')).toHaveCount(0);
});

test('spectator leaderboard: populated state shows seeded entries and hides empty message', async ({
  page,
}) => {
  await page.goto('/');
  // Seed the real storage schema (intercept01.leaderboard.v1), deliberately
  // out of score order: loadLeaderboard sorts on read (score desc).
  await page.evaluate(() => {
    const entries = [
      {
        tag: 'BOB', score: 500, accuracy: 0.5, medianResponseMs: 1200,
        bestStreak: 3, correct: 5, attempts: 10,
        endedAt: '2026-01-01T00:00:00.000Z', runId: 'seeded-bob',
      },
      {
        tag: 'ACE', score: 1234, accuracy: 0.8, medianResponseMs: 900,
        bestStreak: 5, correct: 8, attempts: 10,
        endedAt: '2026-01-01T00:00:00.000Z', runId: 'seeded-ace',
      },
    ];
    localStorage.setItem('intercept01.leaderboard.v1', JSON.stringify(entries));
  });
  await page.goto('/#/leaderboard');
  await expect(page.locator('#screen-spectator')).toBeVisible();
  await expect(page.locator('#spectator-list li')).toHaveCount(2);
  await expect(page.locator('#spectator-list li').first()).toContainText('ACE');
  await expect(page.locator('#spectator-list li').first()).toContainText('1234');
  await expect(page.locator('#spectator-list li').nth(1)).toContainText('BOB');
  await expect(page.locator('#spectator-empty')).toBeHidden();
});

// ------------------------------------------------------------------- offline

test('offline reload works after the service worker caches the shell', async ({
  page,
  context,
}) => {
  await page.goto('/');
  await expect(page.locator('#btn-start')).toBeVisible();

  // Wait until the service worker is active, controls this page, and the
  // current precache is populated. Also capture the stored responses'
  // Vary headers: Round 11's failure was precached assets stored with
  // `Vary: Origin` (request Origin "null" from addAll) missing against
  // real Origin-bearing requests under default Vary matching.
  const precache = await page.evaluate(async () => {
    const registration = await navigator.serviceWorker.ready;
    if (!registration.active) throw new Error('Service worker not active');
    for (let attempt = 0; attempt < 50 && !navigator.serviceWorker.controller; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    const names = await caches.keys();
    const current =
      names.find((n) => n.startsWith('intercept01-')) ?? names[names.length - 1];
    if (!current) throw new Error('No precache found');
    const cache = await caches.open(current);
    const keys = await cache.keys();
    const urls = keys.map((k) => new URL(k.url).pathname);
    const vary: Record<string, string | null> = {};
    for (const req of keys) {
      const path = new URL(req.url).pathname;
      if (path.endsWith('.js') || path.endsWith('.css')) {
        const res = await cache.match(req);
        vary[path] = res?.headers.get('vary') ?? null;
      }
    }
    return {
      cacheName: current,
      urls,
      vary,
      controlled: navigator.serviceWorker.controller !== null,
    };
  });
  expect(precache.controlled).toBe(true);
  expect(precache.urls.some((u) => u.endsWith('.css'))).toBe(true);
  expect(precache.urls.some((u) => u.endsWith('.js'))).toBe(true);
  // Focused Vary-mismatch evidence: whenever the stored asset responses
  // carry a Vary header, it must be the Origin vary that caused the
  // Round 11 miss. (If a server sends no Vary, the offline asset
  // assertions below still verify the outcome end-to-end.)
  const varyValues = Object.values(precache.vary).join(' ');
  if (varyValues) expect(varyValues.toLowerCase()).toContain('origin');

  await context.setOffline(true);
  try {
    const cssResponsePromise = page.waitForResponse(
      (r) => new URL(r.url()).pathname.endsWith('.css'),
      { timeout: 15_000 },
    );
    const jsResponsePromise = page.waitForResponse(
      (r) => new URL(r.url()).pathname.endsWith('.js'),
      { timeout: 15_000 },
    );
    await page.reload();
    const [cssResponse, jsResponse] = await Promise.all([
      cssResponsePromise,
      jsResponsePromise,
    ]);

    // The hashed assets themselves must succeed offline, from the SW.
    expect(cssResponse.status()).toBe(200);
    expect(jsResponse.status()).toBe(200);
    expect(cssResponse.fromServiceWorker()).toBe(true);
    expect(jsResponse.fromServiceWorker()).toBe(true);

    await expect(page.locator('#screen-title')).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('#btn-start')).toBeVisible();

    // Styled + initialised: computed styles only exist if the hashed CSS
    // loaded, and the Phaser canvas only exists if the hashed JS ran.
    const styled = await page.evaluate(() => {
      const kicker = document.querySelector('.kicker');
      return {
        bodyBg: getComputedStyle(document.body).backgroundColor,
        kickerColor: kicker ? getComputedStyle(kicker).color : null,
        canvas: document.querySelector('#game-root canvas') !== null,
      };
    });
    // VECTOR palette (redesign): --bg #070b10, --cyan #35f2d0.
    expect(styled.bodyBg).toBe('rgb(7, 11, 16)');
    expect(styled.kickerColor).toBe('rgb(53, 242, 208)');
    expect(styled.canvas).toBe(true);

    // The game actually starts offline (JS wiring + scene boot).
    await page.locator('#btn-start').click();
    await expect(page.locator('#screen-title')).toBeHidden({ timeout: 15_000 });
  } finally {
    await context.setOffline(false);
  }
});

// ------------------------------------------------------------------------ S3

test('keyboard: Enter on a focused non-Start button does not start a run (S3)', async ({
  page,
}) => {
  await page.goto('/?test=1');
  await expect(page.locator('#btn-sound')).toBeVisible();
  // Focus the Sound button and press Enter: it must only toggle sound.
  await page.locator('#btn-sound').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#btn-sound')).toHaveText('Sound: off');
  await expect(page.locator('#screen-title')).toBeVisible();
  const state = await debugState(page);
  expect(state.phase).toBe('attract');

  // Enter on the Start button itself (native activation) starts exactly
  // one run; a second Enter during countdown must not restart it.
  await page.locator('#btn-start').focus();
  await page.keyboard.press('Enter');
  await page.waitForFunction(
    () =>
      (window as unknown as { __intercept?: { getState: () => DebugState } }).__intercept
        ?.getState().phase === 'countdown',
    undefined,
    { timeout: 10_000, polling: 150 },
  );
  await page.keyboard.press('Enter');
  const during = await debugState(page);
  expect(['countdown', 'showing']).toContain(during.phase);
});

// ------------------------------------------------- toast visibility (R12)

const ABORT_TOAST = 'Run aborted — the tab was hidden. No score recorded.';
const FULLSCREEN_TOAST = 'Fullscreen is not available in this browser view.';

/**
 * Deterministic visibility fixture (Round 13). A second Playwright page
 * brought to front does NOT reliably change this page's
 * visibilityState in every execution environment (Round 12 tests timed
 * out in hidePage on the local run), so instead we install configurable
 * getters for document.visibilityState/document.hidden BEFORE any app
 * script runs (addInitScript), then drive transitions explicitly with
 * setVisibility(). The app's real visibilitychange handlers execute;
 * only the browser's visibility *source* is controlled. NOTE: this
 * validates application event handling under synthetic transitions —
 * real browser tab-switch behaviour still needs manual confirmation.
 */
async function installVisibilityFixture(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as { __interceptVisibilityState?: string };
    w.__interceptVisibilityState = 'visible';
    const define = (prop: string, get: () => unknown): void => {
      try {
        Object.defineProperty(Document.prototype, prop, { configurable: true, get });
      } catch {
        Object.defineProperty(document, prop, { configurable: true, get });
      }
    };
    define('visibilityState', () => w.__interceptVisibilityState);
    define('hidden', () => w.__interceptVisibilityState === 'hidden');
  });
}

/** Post-dispatch snapshot returned by setVisibility() (Round 15). */
interface VisibilitySnapshot {
  state: string;
  hidden: boolean;
  toast: { text: string; hidden: boolean } | null;
}

/**
 * Drive one visibility transition and read the result back in a SINGLE
 * page.evaluate() (Round 15): set the fixture state, dispatch
 * visibilitychange (document listeners run synchronously during
 * dispatch), then read visibility + toast state in the same task.
 * The Round 14 local trace showed the previous shape — dispatch, then
 * a separate waitForFunction() poll, then a second evaluate() — let
 * helper latency (≳1s on the local runner) consume the toast's
 * banked remaining duration after resume, so assertions started
 * after the toast had already expired. Callers now assert on the
 * returned snapshot immediately, with no extra browser round trips.
 */
async function setVisibility(
  page: Page,
  state: 'hidden' | 'visible',
): Promise<VisibilitySnapshot> {
  const snap = await page.evaluate((next: string) => {
    const w = window as unknown as { __interceptVisibilityState?: string };
    w.__interceptVisibilityState = next;
    document.dispatchEvent(new Event('visibilitychange'));
    const el = document.querySelector<HTMLElement>('#toast');
    return {
      state: document.visibilityState,
      hidden: document.hidden,
      toast: el ? { text: el.textContent ?? '', hidden: el.hidden } : null,
    };
  }, state);
  expect(snap.state).toBe(state);
  expect(snap.hidden).toBe(state === 'hidden');
  return snap;
}

/**
 * Deterministic toast timing via Playwright's Clock API (Round 16).
 * Round 15's real-time waits still failed on the local Chromium 139
 * runner (17 passed / 4 failed; toasts already hidden at the +3500 /
 * +900 / +1500 ms post-return assertions) even though the same-task
 * snapshots proved the app pauses/resumes correctly. Fixed real-time
 * waits are not robust on that runner, so the three visibility tests
 * below advance VIRTUAL time with page.clock.fastForward() instead.
 *
 * Pattern (Playwright 1.54 Clock API): install the clock before
 * navigation — timers then run normally during page load so Phaser
 * startup and the run-up to the deciding phase proceed in real
 * time; freezeClock() pauses at the current mocked instant via
 * pauseAt(), after which fastForward() advances virtual time
 * deterministically and fires the app's real (mocked) timers. The
 * app's own handlers and timers are untouched — only the clock
 * source is controlled. (shouldAdvanceTime is a later Playwright
 * option and does not exist in the installed 1.54 typings.)
 */
async function installDeterministicClock(page: Page): Promise<void> {
  await page.clock.install();
}

async function freezeClock(page: Page): Promise<void> {
  // pauseAt() must target a FUTURE mocked instant: the clock keeps
  // flowing between the Date.now() read and the pauseAt() call, so
  // pauseAt(now) races and throws "Cannot fast-forward to the past"
  // (observed in this sandbox). Targeting now+5s is safe at every
  // freeze point used here — no toast timer exists yet (freeze
  // always precedes toast creation/hidden dispatch), Phaser clamps
  // per-frame dt to 1000ms, and subsequent fastForward() advances are
  // relative to the pause instant.
  const now = await page.evaluate(() => Date.now());
  await page.clock.pauseAt(now + 5000);
}

/** Read #toast state in one evaluate (works with the clock frozen). */
async function readToast(page: Page): Promise<{ text: string; hidden: boolean | null }> {
  return page.evaluate(() => {
    const el = document.querySelector<HTMLElement>('#toast');
    return { text: el?.textContent ?? '', hidden: el?.hidden ?? null };
  });
}

async function stubFullscreenFailure(page: Page): Promise<void> {
  await page.evaluate(() => {
    document.documentElement.requestFullscreen = () =>
      Promise.reject(new Error('fullscreen denied'));
  });
}

test('hidden tab: abort toast stays pending while hidden and shows for its full duration on return', async ({
  page,
}) => {
  await installVisibilityFixture(page);
  await installDeterministicClock(page);
  await page.goto('/?test=1');
  await page.locator('#btn-start').click();
  await waitForDeciding(page);
  // Score in this run first (via the debug hook, isolating this test from
  // keyboard input): the abort must still record nothing.
  const answered = await page.evaluate(() => {
    const hook = (window as unknown as { __intercept?: InterceptHook }).__intercept;
    return hook ? hook.answerCorrect() : false;
  });
  expect(answered).toBe(true);
  await waitScoreAbove(page, 0);

  // Round 16: freeze virtual time BEFORE dispatching hidden (the
  // run-up above ran in real time so Phaser reached deciding).
  await freezeClock(page);
  let visibleSnap: VisibilitySnapshot | undefined;
  const hiddenSnap = await setVisibility(page, 'hidden');
  // Same-task evidence: the abort fired synchronously during the
  // hidden dispatch and the toast is already pending (Round 15).
  expect(hiddenSnap.toast).toEqual({ text: ABORT_TOAST, hidden: true });
  try {
    // The abort fired while hidden: toast text is set but pending.
    // Advancing virtual time 5.5s while hidden must not expire it
    // (its 5s countdown has not started).
    await page.clock.fastForward(5500);
    const pending = await page.evaluate(() => {
      const el = document.querySelector<HTMLElement>('#toast');
      return { text: el?.textContent ?? '', hidden: el?.hidden ?? null };
    });
    expect(pending).toEqual({ text: ABORT_TOAST, hidden: true });

    // No result/score recorded for the aborted run.
    const state = await debugState(page);
    expect(state.phase).toBe('attract');
    expect(state.score).toBe(0);
    const stored = await page.evaluate(() =>
      localStorage.getItem('intercept01.leaderboard.v1'),
    );
    expect(stored).toBeNull();
    await expect(page.locator('#screen-results')).toBeHidden();
  } finally {
    visibleSnap = await setVisibility(page, 'visible');
  }

  // Immediate same-task evidence (Round 15): the pending abort toast
  // is shown by the synchronous visible dispatch, before any further
  // browser round trips. Then: title screen, toast visible with the
  // exact abort text, and still visible well into its duration (it
  // was not consumed during the 5.5s spent hidden above).
  expect(visibleSnap?.toast).toEqual({ text: ABORT_TOAST, hidden: false });
  await expect(page.locator('#screen-title')).toBeVisible();
  await expect(page.locator('#toast')).toBeVisible();
  await expect(page.locator('#toast')).toHaveText(ABORT_TOAST);
  await expect(page.locator('#best-line')).toBeHidden();
  // Round 16: deterministic duration proof in virtual time — still
  // shown at +4500ms of the 5000ms duration, hidden after +5500ms.
  await page.clock.fastForward(4500);
  const stillShown = await readToast(page);
  expect(stillShown).toEqual({ text: ABORT_TOAST, hidden: false });
  await page.clock.fastForward(1000);
  await expect(page.locator('#toast')).toBeHidden();
});

test('toast: normal visible-page toast shows then hides on its usual duration', async ({
  page,
}) => {
  await page.goto('/');
  await stubFullscreenFailure(page);
  await page.locator('#btn-fullscreen').click();
  await expect(page.locator('#toast')).toBeVisible();
  await expect(page.locator('#toast')).toHaveText(FULLSCREEN_TOAST);
  await expect(page.locator('#toast')).toBeHidden({ timeout: 5000 });
});

test('toast: hiding mid-toast pauses the remaining duration and resumes on return', async ({
  page,
}) => {
  await installVisibilityFixture(page);
  await installDeterministicClock(page);
  await page.goto('/');
  await stubFullscreenFailure(page);
  // Round 16: freeze virtual time BEFORE creating the toast, so its
  // 2800ms segment starts at a known instant and banking is exact:
  // advance 500ms visible → hide banks exactly 2300ms. (Round 15's
  // real-time version still failed on the local Chromium 139 runner:
  // helper/assertion latency after resume exceeded the remainder.)
  await freezeClock(page);
  await page.locator('#btn-fullscreen').click();
  await expect(page.locator('#toast')).toBeVisible();
  await page.clock.fastForward(500);
  expect(await readToast(page)).toEqual({ text: FULLSCREEN_TOAST, hidden: false });
  const hiddenSnap = await setVisibility(page, 'hidden');
  // Same-task evidence: a visible toast becomes hidden synchronously
  // when the page switches to hidden, with 2300ms banked.
  expect(hiddenSnap.toast).toEqual({ text: FULLSCREEN_TOAST, hidden: true });
  // Advance 3200ms while hidden — longer than the FULL 2800ms: an
  // unpaused timer would expire; a paused one keeps its 2300ms bank.
  await page.clock.fastForward(3200);
  expect(await readToast(page)).toEqual({ text: FULLSCREEN_TOAST, hidden: true });
  const visibleSnap = await setVisibility(page, 'visible');
  // Immediate same-task evidence: resume reveals the toast at the
  // dispatch itself, before any helper/assertion round trips.
  expect(visibleSnap.toast).toEqual({ text: FULLSCREEN_TOAST, hidden: false });
  await expect(page.locator('#toast')).toBeVisible();
  await expect(page.locator('#toast')).toHaveText(FULLSCREEN_TOAST);
  // Still visible 2000ms after resume (< 2300ms banked), then hidden
  // by 2400ms after resume (> 2300ms banked). A timer restarted from
  // the full 2800ms on resume would still be visible at 2400ms, so
  // this proves the REMAINING duration was preserved exactly.
  await page.clock.fastForward(2000);
  expect(await readToast(page)).toEqual({ text: FULLSCREEN_TOAST, hidden: false });
  await page.clock.fastForward(400);
  await expect(page.locator('#toast')).toBeHidden();
});

test('toast: a newer toast replaces a pending older toast while hidden, with no duplicates', async ({
  page,
}) => {
  await installVisibilityFixture(page);
  await installDeterministicClock(page);
  await page.goto('/?test=1');
  await stubFullscreenFailure(page);
  await page.locator('#btn-start').click();
  await waitForDeciding(page);

  // Round 16: freeze virtual time before the hidden dispatch (run-up
  // ran in real time so Phaser reached deciding).
  await freezeClock(page);
  let visibleSnap: VisibilitySnapshot | undefined;
  const hiddenSnap = await setVisibility(page, 'hidden');
  // Same-task evidence: abort toast pending at dispatch.
  expect(hiddenSnap.toast).toEqual({ text: ABORT_TOAST, hidden: true });
  try {
    // A newer toast is raised while still hidden (via the Fullscreen
    // button's failure path). It must replace the pending abort
    // toast, not queue behind or duplicate it.
    await page.evaluate(() => {
      document.querySelector<HTMLButtonElement>('#btn-fullscreen')?.click();
    });
    await page.waitForFunction(
      (want: string) =>
        document.querySelector<HTMLElement>('#toast')?.textContent === want,
      FULLSCREEN_TOAST,
      { timeout: 10_000, polling: 100 },
    );
    expect(await readToast(page)).toEqual({ text: FULLSCREEN_TOAST, hidden: true });
    // Advancing virtual time while hidden changes nothing: the
    // replacement stays pending (no timer running, nothing queued).
    await page.clock.fastForward(1000);
    expect(await readToast(page)).toEqual({ text: FULLSCREEN_TOAST, hidden: true });
  } finally {
    visibleSnap = await setVisibility(page, 'visible');
  }

  // Immediate same-task evidence: the replacement toast is revealed
  // by the synchronous visible dispatch itself.
  expect(visibleSnap?.toast).toEqual({ text: FULLSCREEN_TOAST, hidden: false });
  await expect(page.locator('#toast')).toBeVisible();
  await expect(page.locator('#toast')).toHaveText(FULLSCREEN_TOAST);
  // Round 16: deterministic duration proof — still visible at
  // +2700ms of its full 2800ms (hidden time consumed none of it),
  // hidden by +2900ms.
  await page.clock.fastForward(2700);
  expect(await readToast(page)).toEqual({ text: FULLSCREEN_TOAST, hidden: false });
  await page.clock.fastForward(200);
  await expect(page.locator('#toast')).toBeHidden();
  // The replaced abort toast never resurfaces afterwards.
  const after = await page.evaluate(() => document.querySelector<HTMLElement>('#toast')?.textContent ?? '');
  expect(after).toBe(FULLSCREEN_TOAST);
});

// ---------------------------------------------------------- reduced motion

test('reduced motion: media query active and debug-hook answer scores (input-independent)', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/?test=1');
  const mediaActive = await page.evaluate(
    () => window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  );
  expect(mediaActive).toBe(true);

  await page.locator('#btn-start').click();
  await waitForDeciding(page);
  const ok = await page.evaluate(() => {
    const hook = (window as unknown as { __intercept?: InterceptHook }).__intercept;
    return hook ? hook.answerCorrect() : false;
  });
  expect(ok).toBe(true);
  await waitScoreAbove(page, 0);
  // Essential feedback/loop continues: the next challenge starts showing.
  await waitForPhase(page, 'showing');
});

test('reduced motion: pointer click on the correct node scores', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/?test=1');
  const mediaActive = await page.evaluate(
    () => window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  );
  expect(mediaActive).toBe(true);

  await page.locator('#btn-start').click();
  const deciding = await waitForDeciding(page);
  await clickNode(page, deciding.challenge?.answer as number);
  await waitScoreAbove(page, 0);
});

test('reduced motion: keyboard call still registers with prefers-reduced-motion (S8)', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/?test=1');
  await page.locator('#btn-start').click();
  const deciding = await waitForDeciding(page);
  await pressNode(page, deciding.challenge?.answer as number);
  await waitScoreAbove(page, 0);
});

// ---------------------------------------------------------- tutorial (R17)

/**
 * Dedicated tutorial coverage on CLEAN first-visit contexts (the
 * beforeEach marker above only applies to the default page fixture).
 * Practice answer is node 4 — pinned by src/logic/tutorial.test.ts
 * against the production nextStepState walk [6, 11, 14, 9] → 4.
 */
async function openFreshTutorialPage(
  browser: Browser,
): Promise<{ context: Awaited<ReturnType<Browser['newContext']>>; page: Page }> {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  await page.goto('/?test=1');
  return { context, page };
}

async function gotoPractice(page: Page): Promise<void> {
  for (let i = 0; i < 4; i++) await page.locator('#btn-tutorial-next').click();
  await expect(page.locator('#tutorial-practice')).toBeVisible();
  await page.waitForFunction(
    () =>
      document
        .getElementById('practice-prompt')
        ?.textContent?.includes('Which node') ?? false,
    undefined,
    { timeout: 10_000 },
  );
}

test('tutorial: first visit automatically opens the tutorial (step 1)', async ({ browser }) => {
  const { context, page } = await openFreshTutorialPage(browser);
  try {
    await expect(page.locator('#screen-tutorial')).toBeVisible();
    await expect(page.locator('.tutorial-step[data-step="1"]')).toBeVisible();
    await expect(page.locator('#tutorial-progress')).toHaveText('Step 1 of 4');
    await expect(page.locator('#btn-tutorial-skip')).toBeVisible();
  } finally {
    await context.close();
  }
});

test('tutorial: navigation works (Next / Back with progress)', async ({ browser }) => {
  const { context, page } = await openFreshTutorialPage(browser);
  try {
    await page.locator('#btn-tutorial-next').click();
    await expect(page.locator('.tutorial-step[data-step="2"]')).toBeVisible();
    await expect(page.locator('.tutorial-step[data-step="1"]')).toBeHidden();
    await expect(page.locator('#tutorial-progress')).toHaveText('Step 2 of 4');
    await page.locator('#btn-tutorial-back').click();
    await expect(page.locator('.tutorial-step[data-step="1"]')).toBeVisible();
    await expect(page.locator('#tutorial-progress')).toHaveText('Step 1 of 4');
  } finally {
    await context.close();
  }
});

test('tutorial: bounce illustration and explanation appear at step 2', async ({ browser }) => {
  const { context, page } = await openFreshTutorialPage(browser);
  try {
    await page.locator('#btn-tutorial-next').click();
    const step2 = page.locator('.tutorial-step[data-step="2"]');
    await expect(step2).toBeVisible();
    await expect(step2.locator('svg').first()).toBeVisible();
    await expect(step2).toContainText(/reverses/);
    await expect(step2).toContainText(/both axes reverse/);
    await expect(step2).toContainText(/Right edge/);
  } finally {
    await context.close();
  }
});

test('tutorial: skip records the outcome and does not reopen on return', async ({ browser }) => {
  const { context, page } = await openFreshTutorialPage(browser);
  try {
    await page.locator('#btn-tutorial-skip').click();
    await expect(page.locator('#screen-tutorial')).toBeHidden();
    await expect(page.locator('#screen-title')).toBeVisible();
    const flag = await page.evaluate(() =>
      localStorage.getItem('intercept01.tutorial.completed.v1'),
    );
    expect(flag).toContain('skipped');
    await page.reload();
    await expect(page.locator('#screen-title')).toBeVisible();
    await expect(page.locator('#screen-tutorial')).toBeHidden();
  } finally {
    await context.close();
  }
});

test('tutorial: completing practice enables the real start action (no auto-start)', async ({
  browser,
}) => {
  const { context, page } = await openFreshTutorialPage(browser);
  try {
    await gotoPractice(page);
    await page.locator('.practice-node[data-node="4"]').click();
    await expect(page.locator('#practice-feedback')).toContainText('Correct');
    await expect(page.locator('#tutorial-done')).toBeVisible();
    // No scored run was auto-started by completing the tutorial.
    const state = await debugState(page);
    expect(state.phase).toBe('attract');
    expect(state.score).toBe(0);
    await page.locator('#btn-tutorial-start').click();
    await expect(page.locator('#screen-tutorial')).toBeHidden();
    await expect(page.locator('#screen-title')).toBeVisible();
    await expect(page.locator('#btn-start')).toBeVisible();
    // Returning visit: completed tutorial does not auto-reopen.
    await page.reload();
    await expect(page.locator('#screen-title')).toBeVisible();
    await expect(page.locator('#screen-tutorial')).toBeHidden();
  } finally {
    await context.close();
  }
});

test('tutorial: practice rejects wrong answers with help, accepts correct — without scoring', async ({
  browser,
}) => {
  const { context, page } = await openFreshTutorialPage(browser);
  try {
    await gotoPractice(page);
    // Wrong: node 9 is the LAST shown node — must be rejected with
    // the "one step further" explanation, and nothing is scored.
    await page.locator('.practice-node[data-node="9"]').click();
    await expect(page.locator('#practice-feedback')).toContainText(/last node/);
    let state = await debugState(page);
    expect(state.score).toBe(0);
    expect(state.phase).toBe('attract');
    // Correct next node (after the wall bounce): accepted.
    await page.locator('.practice-node[data-node="4"]').click();
    await expect(page.locator('#practice-feedback')).toContainText('Correct');
    state = await debugState(page);
    expect(state.score).toBe(0);
    expect(state.phase).toBe('attract');
    const stored = await page.evaluate(() =>
      localStorage.getItem('intercept01.leaderboard.v1'),
    );
    expect(stored).toBeNull();
  } finally {
    await context.close();
  }
});

test('tutorial: How to Play manually reopens the tutorial without touching stored data', async ({
  browser,
}) => {
  const { context, page } = await openFreshTutorialPage(browser);
  try {
    // Dismiss the first-visit tutorial, then reopen it manually.
    await page.locator('#btn-tutorial-skip').click();
    await expect(page.locator('#screen-title')).toBeVisible();
    await page.locator('#btn-howto').click();
    await expect(page.locator('#screen-tutorial')).toBeVisible();
    await expect(page.locator('.tutorial-step[data-step="1"]')).toBeVisible();
    // Reopening must not clear leaderboard data: storage (still
    // empty here) is untouched apart from the tutorial flag.
    const stored = await page.evaluate(() =>
      localStorage.getItem('intercept01.leaderboard.v1'),
    );
    expect(stored).toBeNull();
    const flag = await page.evaluate(() =>
      localStorage.getItem('intercept01.tutorial.completed.v1'),
    );
    expect(flag).toContain('skipped');
  } finally {
    await context.close();
  }
});

// ------------------------------------------- responsive intro/tutorial
/**
 * Responsive regression coverage (2026-12-19 repair): the title screen
 * and tutorial must remain fully usable at desktop, tablet, mobile
 * portrait and mobile landscape sizes. Regression being pinned: panels
 * taller than the viewport were top-clipped by flex centring inside a
 * scrolling screen (header/title unreachable), tutorial SVGs forced
 * oversized stacked diagrams, and navigation could be pushed
 * off-screen. Assertions use real bounding boxes after scrolling the
 * relevant region into view, so scrollable content is judged by
 * reachability — exactly what a player experiences. One test per
 * viewport keeps timeouts isolated (fresh-context Phaser boot per size).
 */
const RESPONSIVE_VIEWPORTS: Array<{ name: string; width: number; height: number }> = [
  { name: '1920x1080', width: 1920, height: 1080 },
  { name: '1366x768', width: 1366, height: 768 },
  { name: '1280x720', width: 1280, height: 720 },
  { name: '1024x768', width: 1024, height: 768 },
  { name: '768x1024', width: 768, height: 1024 },
  { name: '430x932', width: 430, height: 932 },
  { name: '390x844', width: 390, height: 844 },
  { name: '375x667', width: 375, height: 667 },
  { name: '360x800', width: 360, height: 800 },
  { name: '844x390', width: 844, height: 390 },
  { name: '667x375', width: 667, height: 375 },
];

interface RectLike {
  x: number;
  y: number;
  width: number;
  height: number;
  right: number;
  bottom: number;
}

async function rectOf(page: Page, selector: string): Promise<RectLike | null> {
  return page.evaluate((sel: string) => {
    const el = document.querySelector(sel);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.x, y: r.y, width: r.width, height: r.height, right: r.right, bottom: r.bottom };
  }, selector);
}

async function expectNoHorizontalOverflow(page: Page): Promise<void> {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
}

/**
 * Scroll the element into view (native nearest-edge scroll across all
 * nested scroll regions — fast and stability-independent, unlike the
 * actionability wait) and assert its box sits inside the viewport.
 */
async function expectReachable(locator: Locator): Promise<RectLike> {
  const box = await locator.evaluate((el: Element) => {
    el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    const r = el.getBoundingClientRect();
    return { x: r.x, y: r.y, width: r.width, height: r.height, right: r.right, bottom: r.bottom };
  });
  const vp = locator.page().viewportSize();
  expect(vp).not.toBeNull();
  expect(box.width, 'element must have size (not hidden)').toBeGreaterThan(0);
  expect(box.height).toBeGreaterThan(0);
  expect(box.x).toBeGreaterThanOrEqual(-1);
  expect(box.y).toBeGreaterThanOrEqual(-1);
  expect(box.right).toBeLessThanOrEqual(vp!.width + 1);
  expect(box.bottom).toBeLessThanOrEqual(vp!.height + 1);
  return box;
}

async function expectPanelTopReachable(page: Page, screenSelector: string, panelSelector: string): Promise<void> {
  // With every scroll region rewound to the top, the panel's top edge
  // must be inside the viewport — the pre-repair flex-centring bug left
  // it above the scroll origin, permanently clipped.
  await page.evaluate(
    (sel: string) => {
      for (const el of document.querySelectorAll(sel)) el.scrollTop = 0;
    },
    `${screenSelector}, #tutorial-steps, #tutorial-practice, #tutorial-done`,
  );
  await page.waitForTimeout(50);
  const panel = await rectOf(page, panelSelector);
  expect(panel, `panel ${panelSelector}`).not.toBeNull();
  expect(panel!.y).toBeGreaterThanOrEqual(-1);
  expect(panel!.x).toBeGreaterThanOrEqual(-1);
}

function intersectionArea(a: RectLike, b: RectLike): number {
  const w = Math.min(a.right, b.right) - Math.max(a.x, b.x);
  const h = Math.min(a.bottom, b.bottom) - Math.max(a.y, b.y);
  return w > 1 && h > 1 ? w * h : 0;
}

for (const vp of RESPONSIVE_VIEWPORTS) {
  test(`responsive intro ${vp.name}: usable, no clipping or overlap`, async ({ browser }) => {
    test.setTimeout(150_000);
    const context = await browser.newContext({
      viewport: { width: vp.width, height: vp.height },
      hasTouch: vp.width <= 430,
    });
    const page = await context.newPage();
    await markTutorialCompleted(page);
    await page.goto('/?test=1');
    await expect(page.locator('#screen-title')).toBeVisible();
    await expectPanelTopReachable(page, '#screen-title', '.panel--title');
    await expectReachable(page.locator('.game-title'));
    await expectReachable(page.locator('.tagline'));
    await expectReachable(page.locator('#btn-start'));
    await expect(page.locator('#btn-start')).toBeEnabled();
    for (const sel of ['#btn-howto', '#btn-board', '#btn-sound', '#btn-fullscreen']) {
      await expectReachable(page.locator(sel));
    }
    // No two essential controls overlap each other.
    const rects: RectLike[] = [];
    for (const sel of ['#btn-start', '#btn-howto', '#btn-board', '#btn-sound', '#btn-fullscreen']) {
      rects.push(await expectReachable(page.locator(sel)));
    }
    for (let i = 0; i < rects.length; i++) {
      for (let j = i + 1; j < rects.length; j++) {
        expect(intersectionArea(rects[i]!, rects[j]!)).toBe(0);
      }
    }
    await expectNoHorizontalOverflow(page);
    await context.close();
  });
}

for (const vp of RESPONSIVE_VIEWPORTS) {
  test(`responsive tutorial ${vp.name}: steps, practice and nav fit`, async ({ browser }) => {
    test.setTimeout(240_000);
    const context = await browser.newContext({
      viewport: { width: vp.width, height: vp.height },
      hasTouch: vp.width <= 430,
    });
    const page = await context.newPage();
    await page.goto('/?test=1'); // fresh first visit -> tutorial auto-opens
    await expect(page.locator('#screen-tutorial')).toBeVisible();

    for (let step = 1; step <= 4; step++) {
      await expect(page.locator(`.tutorial-step[data-step="${step}"]`)).toBeVisible();
      await expect(page.locator('#tutorial-progress')).toHaveText(`Step ${step} of 4`);
      await expectPanelTopReachable(page, '#screen-tutorial', '.panel--tutorial');
      await expectReachable(page.locator('.tutorial-head'));
      await expectReachable(page.locator('#btn-tutorial-skip'));
      const nextBox = await expectReachable(page.locator('#btn-tutorial-next'));
      if (step > 1) {
        const backBox = await expectReachable(page.locator('#btn-tutorial-back'));
        expect(intersectionArea(backBox, nextBox)).toBe(0);
      }
      // Illustration stays inside the card horizontally.
      const inside = await page.evaluate((s: number) => {
        const svg = document.querySelector(
          `.tutorial-step[data-step="${s}"] .tutorial-svg`,
        ) as SVGSVGElement | null;
        const panel = document.querySelector('.panel--tutorial');
        if (!svg || !panel) return false;
        svg.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        const a = svg.getBoundingClientRect();
        const b = panel.getBoundingClientRect();
        return a.width > 0 && a.left >= b.left - 1 && a.right <= b.right + 1;
      }, step);
      expect(inside, `step ${step} illustration inside card at ${vp.name}`).toBe(true);
      await expectNoHorizontalOverflow(page);
      await page.locator('#btn-tutorial-next').click();
    }

    // Practice: every node reachable with a comfortable touch target,
    // replay reachable.
    await expect(page.locator('#tutorial-practice')).toBeVisible();
    await page.waitForFunction(
      () =>
        document.getElementById('practice-prompt')?.textContent?.includes('Which node') ??
        false,
      undefined,
      { timeout: 15_000 },
    );
    await expectPanelTopReachable(page, '#screen-tutorial', '.panel--tutorial');
    await expectReachable(page.locator('#btn-tutorial-skip'));
    for (let node = 0; node < 16; node++) {
      const box = await expectReachable(page.locator(`.practice-node[data-node="${node}"]`));
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
    }
    await expectReachable(page.locator('#btn-practice-replay'));
    await expectNoHorizontalOverflow(page);

    // Complete practice (pinned answer node 4) -> completion controls.
    await page.locator('.practice-node[data-node="4"]').click();
    await expect(page.locator('#tutorial-done')).toBeVisible();
    await expectPanelTopReachable(page, '#screen-tutorial', '.panel--tutorial');
    await expectReachable(page.locator('#btn-tutorial-start'));
    await expectNoHorizontalOverflow(page);
    await context.close();
  });
}

test('responsive: tutorial works with reduced motion at portrait and landscape sizes', async ({
  browser,
}) => {
  test.setTimeout(180_000);
  for (const vp of [
    { width: 390, height: 844 },
    { width: 844, height: 390 },
  ]) {
    const context = await browser.newContext({
      viewport: vp,
      reducedMotion: 'reduce',
      hasTouch: true,
    });
    const page = await context.newPage();
    await page.goto('/?test=1');
    await expect(page.locator('#screen-tutorial')).toBeVisible();
    await expect(page.locator('.tutorial-step[data-step="1"]')).toBeVisible();
    await expectPanelTopReachable(page, '#screen-tutorial', '.panel--tutorial');
    await expectReachable(page.locator('#btn-tutorial-next'));
    await expectNoHorizontalOverflow(page);
    for (let i = 0; i < 4; i++) await page.locator('#btn-tutorial-next').click();
    await expect(page.locator('#tutorial-practice')).toBeVisible();
    await page.waitForFunction(
      () =>
        document.getElementById('practice-prompt')?.textContent?.includes('Which node') ??
        false,
      undefined,
      { timeout: 15_000 },
    );
    await page.locator('.practice-node[data-node="4"]').click();
    await expect(page.locator('#tutorial-done')).toBeVisible();
    await expectReachable(page.locator('#btn-tutorial-start'));
    await expectNoHorizontalOverflow(page);
    await context.close();
  }
});

// ------------------------------------------------------ about & credits
/**
 * About & Credits dialog (AGPL-3.0-only licensing round): reachable
 * from the title screen, shows creator/copyright/licence with correct
 * links, closes via its control and Escape, usable on mobile.
 */

async function openAboutDialog(
  browser: Browser,
  viewport: { width: number; height: number },
): Promise<{ context: Awaited<ReturnType<Browser['newContext']>>; page: Page }> {
  const context = await browser.newContext({
    viewport,
    hasTouch: viewport.width <= 430,
  });
  const page = await context.newPage();
  await markTutorialCompleted(page); // reach the title screen directly
  await page.goto('/?test=1');
  await expect(page.locator('#screen-title')).toBeVisible();
  await page.locator('#btn-about').click();
  await expect(page.locator('#about-dialog')).toBeVisible();
  return { context, page };
}

async function aboutIsOpen(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const d = document.getElementById('about-dialog') as HTMLDialogElement | null;
    return d?.open ?? false;
  });
}

test('about: opening shows creator, copyright, licence notice and links', async ({ browser }) => {
  const { context, page } = await openAboutDialog(browser, { width: 1280, height: 800 });
  try {
    expect(await aboutIsOpen(page)).toBe(true);
    const dialog = page.locator('#about-dialog');
    await expect(dialog.locator('.about-name')).toHaveText('VECTOR — Read the pattern. Own the grid.');
    await expect(dialog).toContainText('Read the pattern. Own the grid.');
    await expect(dialog).toContainText('Created by Sotonwa Oluwatimilehin Adeola');
    await expect(dialog).toContainText('Copyright (C) 2026 Sotonwa Oluwatimilehin Adeola');
    await expect(dialog).toContainText('AGPL-3.0-only');
    await expect(dialog).toContainText(/without warranty/i);
    await expect(dialog).toContainText(/Redistribution and modification are permitted/);
    const licence = page.locator(
      '#about-dialog a[href="https://www.gnu.org/licenses/agpl-3.0.html"]',
    );
    await expect(licence).toBeVisible();
    const source = page.locator(
      '#about-dialog a[href="https://github.com/timmyspurs12/intercept/tree/arena/653fc27d-intercept"]',
    );
    await expect(source).toBeVisible();
    await expect(source).toHaveText('Source Code');
  } finally {
    await context.close();
  }
});

test('about: close control closes the dialog and returns to the title screen', async ({
  browser,
}) => {
  const { context, page } = await openAboutDialog(browser, { width: 1280, height: 800 });
  try {
    await page.locator('#btn-about-close').click();
    await expect.poll(() => aboutIsOpen(page)).toBe(false);
    await expect(page.locator('#about-dialog')).toBeHidden();
    await expect(page.locator('#screen-title')).toBeVisible();
    await expect(page.locator('#btn-start')).toBeVisible();
  } finally {
    await context.close();
  }
});

test('about: Escape closes the dialog', async ({ browser }) => {
  const { context, page } = await openAboutDialog(browser, { width: 1280, height: 800 });
  try {
    await page.keyboard.press('Escape');
    await expect.poll(() => aboutIsOpen(page)).toBe(false);
    await expect(page.locator('#about-dialog')).toBeHidden();
    // Title screen is intact and the dialog can be reopened afterwards.
    await expect(page.locator('#btn-start')).toBeVisible();
    await page.locator('#btn-about').click();
    await expect.poll(() => aboutIsOpen(page)).toBe(true);
  } finally {
    await context.close();
  }
});

test('about: dialog is usable at a narrow mobile viewport', async ({ browser }) => {
  const { context, page } = await openAboutDialog(browser, { width: 360, height: 800 });
  try {
    const dialogBox = await page.locator('#about-dialog').boundingBox();
    expect(dialogBox).not.toBeNull();
    expect(dialogBox!.x).toBeGreaterThanOrEqual(0);
    expect(dialogBox!.y).toBeGreaterThanOrEqual(0);
    expect(dialogBox!.x + dialogBox!.width).toBeLessThanOrEqual(361);
    expect(dialogBox!.y + dialogBox!.height).toBeLessThanOrEqual(801);
    await expect(page.locator('#about-dialog')).toContainText(
      'Copyright (C) 2026 Sotonwa Oluwatimilehin Adeola',
    );
    await expectReachable(page.locator('#btn-about-close'));
    await expectNoHorizontalOverflow(page);
    await page.locator('#btn-about-close').click();
    await expect.poll(() => aboutIsOpen(page)).toBe(false);
  } finally {
    await context.close();
  }
});

// ------------------------------------------- portrait gameplay (VECTOR)

/**
 * Responsive portrait layout: the canvas runs Phaser Scale.RESIZE and
 * GameScene derives every node/HUD position from computeLayout(). These
 * tests verify the portrait arrangement (HUD top, large centred grid,
 * tracked touch targets) on phone-sized viewports, that landscape keeps
 * the original composition, and that resizing/orienting mid-run moves
 * pixels without touching run state or input alignment.
 */
async function expectLayoutInsideViewport(page: Page, layout: LayoutDebug): Promise<void> {
  const vp = page.viewportSize();
  expect(vp).not.toBeNull();
  expect(layout.width).toBe(vp!.width);
  expect(layout.height).toBe(vp!.height);
  expect(layout.cells).toHaveLength(16);
  // Comfortable touch targets: every cell at least 44x44 CSS px.
  expect(layout.cell).toBeGreaterThanOrEqual(44);
  for (let i = 0; i < 16; i++) {
    const c = layout.cells[i] as { x: number; y: number };
    expect(c.x - layout.cell / 2, `cell ${i} left`).toBeGreaterThanOrEqual(-1);
    expect(c.y - layout.cell / 2, `cell ${i} top`).toBeGreaterThanOrEqual(-1);
    expect(c.x + layout.cell / 2, `cell ${i} right`).toBeLessThanOrEqual(layout.width + 1);
    expect(c.y + layout.cell / 2, `cell ${i} bottom`).toBeLessThanOrEqual(layout.height + 1);
  }
  // Adjacent centres strictly increase (no collapsed/overlapping grid).
  for (let i = 0; i < 3; i++) {
    expect((layout.cells[i + 1] as { x: number }).x).toBeGreaterThan(
      (layout.cells[i] as { x: number }).x,
    );
  }
  expect(layout.gap).toBeGreaterThan(0);
}

test('portrait gameplay 393x873: portrait layout, centred grid, tap scores', async ({ browser }) => {
  test.setTimeout(120_000);
  const context = await browser.newContext({
    viewport: { width: 393, height: 873 },
    hasTouch: true,
    isMobile: true,
  });
  try {
    const page = await context.newPage();
    await markTutorialCompleted(page);
    await page.goto('/?test=1');
    await expect(page.locator('#screen-title')).toBeVisible();
    await expect.poll(() => debugLayout(page).then((l) => l.mode)).toBe('portrait');

    const layout = await debugLayout(page);
    await expectLayoutInsideViewport(page, layout);
    // Grid horizontally centred (left margin ≈ right margin).
    const rightMargin = layout.width - layout.gridX - layout.gridSize;
    expect(Math.abs(layout.gridX - rightMargin)).toBeLessThanOrEqual(2);
    // Canvas fills the viewport (logical size == CSS box, no letterbox).
    const box = await page.locator('canvas').first().boundingBox();
    expect(box).not.toBeNull();
    expect(Math.abs(box!.width - 393)).toBeLessThanOrEqual(1);
    expect(Math.abs(box!.height - 873)).toBeLessThanOrEqual(1);
    await expectNoHorizontalOverflow(page);

    // Pre-measured point (Round 15/16 pattern): tap lands immediately.
    await page.locator('#btn-start').tap();
    const deciding = await waitForDeciding(page);
    const p = nodeClientPoint(box!, layout, deciding.challenge?.answer as number);
    await page.touchscreen.tap(p.x, p.y);
    await waitScoreAbove(page, 0);
  } finally {
    await context.close();
  }
});

test('portrait gameplay 360x800: portrait layout, tap scores', async ({ browser }) => {
  test.setTimeout(120_000);
  const context = await browser.newContext({
    viewport: { width: 360, height: 800 },
    hasTouch: true,
    isMobile: true,
  });
  try {
    const page = await context.newPage();
    await markTutorialCompleted(page);
    await page.goto('/?test=1');
    await expect.poll(() => debugLayout(page).then((l) => l.mode)).toBe('portrait');
    const layout = await debugLayout(page);
    await expectLayoutInsideViewport(page, layout);
    await expectNoHorizontalOverflow(page);
    const box = await page.locator('canvas').first().boundingBox();
    expect(box).not.toBeNull();
    await page.locator('#btn-start').tap();
    const deciding = await waitForDeciding(page);
    const p = nodeClientPoint(box!, layout, deciding.challenge?.answer as number);
    await page.touchscreen.tap(p.x, p.y);
    await waitScoreAbove(page, 0);
  } finally {
    await context.close();
  }
});

test('landscape mobile 844x390: original composition preserved, tap scores', async ({ browser }) => {
  test.setTimeout(120_000);
  const context = await browser.newContext({
    viewport: { width: 844, height: 390 },
    hasTouch: true,
    isMobile: true,
  });
  try {
    const page = await context.newPage();
    await markTutorialCompleted(page);
    await page.goto('/?test=1');
    await expect.poll(() => debugLayout(page).then((l) => l.mode)).toBe('landscape');
    const layout = await debugLayout(page);
    await expectLayoutInsideViewport(page, layout);
    await expectNoHorizontalOverflow(page);
    const box = await page.locator('canvas').first().boundingBox();
    expect(box).not.toBeNull();
    await page.locator('#btn-start').tap();
    const deciding = await waitForDeciding(page);
    const p = nodeClientPoint(box!, layout, deciding.challenge?.answer as number);
    await page.touchscreen.tap(p.x, p.y);
    await waitScoreAbove(page, 0);
  } finally {
    await context.close();
  }
});

test('portrait touch targets: seeded corner-node taps land and score (393x873)', async ({
  browser,
}) => {
  test.setTimeout(240_000);
  const context = await browser.newContext({
    viewport: { width: 393, height: 873 },
    hasTouch: true,
    isMobile: true,
  });
  try {
    const page = await context.newPage();
    await markTutorialCompleted(page);
    await installSeedStub(page);
    await page.goto('/?test=1');
    await expect(page.locator('#btn-start')).toBeVisible();
    await expect.poll(() => debugLayout(page).then((l) => l.mode)).toBe('portrait');
    // All 16 zones derive from the same cells the assertions below tap;
    // the four corners are tapped functionally (seeded first answers),
    // which proves client→logical input mapping at the grid extremes.
    const layout = await debugLayout(page);
    await expectLayoutInsideViewport(page, layout);
    const box = await page.locator('canvas').first().boundingBox();
    expect(box).not.toBeNull();
    for (const node of [0, 3, 12, 15]) {
      const seed = SEED_FOR_NODE[node];
      if (seed === undefined) throw new Error(`No seed for node ${node}`);
      await setRunSeed(page, seed);
      await page.locator('#btn-start').tap();
      const deciding = await waitForDeciding(page);
      await setRunSeed(page, null);
      expect(deciding.challenge?.answer).toBe(node);
      const p = nodeClientPoint(box!, layout, node);
      await page.touchscreen.tap(p.x, p.y);
      await waitScoreAbove(page, 0);
      // Abort back to title and repeat for the next corner.
      await page.keyboard.press('Escape');
      await expect(page.locator('#btn-start')).toBeVisible({ timeout: 10_000 });
    }
  } finally {
    await context.close();
  }
});

test('resize during run: portrait<->landscape keeps run state and input alignment', async ({
  browser,
}) => {
  test.setTimeout(180_000);
  const context = await browser.newContext({
    viewport: { width: 393, height: 873 },
    hasTouch: true,
    isMobile: true,
  });
  try {
    const page = await context.newPage();
    await markTutorialCompleted(page);
    await page.goto('/?test=1');
    await expect.poll(() => debugLayout(page).then((l) => l.mode)).toBe('portrait');
    await page.locator('#btn-start').tap();
    await waitForPhase(page, 'showing');

    // Rotate/resize mid-challenge: layout flips, run state survives.
    await page.setViewportSize({ width: 873, height: 393 });
    await expect.poll(() => debugLayout(page).then((l) => l.mode)).toBe('landscape');
    const midState = await debugState(page);
    expect(midState.integrity).toBe(3);
    expect(['showing', 'hiding', 'deciding']).toContain(midState.phase);

    // Measure in the new orientation, then answer by tap in-window.
    const landBox = await page.locator('canvas').first().boundingBox();
    expect(landBox).not.toBeNull();
    const landLayout = await debugLayout(page);
    await expectLayoutInsideViewport(page, landLayout);
    const deciding = await waitForDeciding(page);
    const p = nodeClientPoint(landBox!, landLayout, deciding.challenge?.answer as number);
    await page.touchscreen.tap(p.x, p.y);
    await waitScoreAbove(page, 0);

    // Resize back to portrait during the next challenge; the run must
    // continue (same score base) and accept the keyboard mapping.
    await waitForPhase(page, 'showing');
    await page.setViewportSize({ width: 393, height: 873 });
    await expect.poll(() => debugLayout(page).then((l) => l.mode)).toBe('portrait');
    const backState = await debugState(page);
    expect(backState.score).toBeGreaterThan(0);
    expect(backState.integrity).toBe(3);
    const deciding2 = await waitForDeciding(page);
    const scoreBefore = deciding2.score;
    await pressNode(page, deciding2.challenge?.answer as number);
    await waitScoreAbove(page, scoreBefore);
  } finally {
    await context.close();
  }
});

test('portrait results overlay 393x873: reachable, no clipping or overflow', async ({ browser }) => {
  test.setTimeout(180_000);
  const context = await browser.newContext({
    viewport: { width: 393, height: 873 },
    hasTouch: true,
    isMobile: true,
  });
  try {
    const page = await context.newPage();
    await markTutorialCompleted(page);
    await page.goto('/?test=1');
    await page.locator('#btn-start').tap();
    // Three misses end the run (integrity 3 -> 0).
    for (let miss = 0; miss < 3; miss++) {
      const state = await waitForDeciding(page);
      const wrongNode = ((state.challenge?.answer as number) + 1) % 16;
      await pressNode(page, wrongNode);
    }
    await expect(page.locator('#screen-results')).toBeVisible({ timeout: 15_000 });
    await expectPanelTopReachable(page, '#screen-results', '.panel--results');
    await expectReachable(page.locator('#btn-again'));
    await expectNoHorizontalOverflow(page);
  } finally {
    await context.close();
  }
});
