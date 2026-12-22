import { expect, test, type Page } from '@playwright/test';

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

interface DebugState {
  phase: string;
  score: number;
  integrity: number;
  challenge: { answer: number } | null;
}

interface InterceptHook {
  getState: () => DebugState;
  answerCorrect: () => boolean;
  answerWrong: () => boolean;
}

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

/** Canvas point for a node (mirrors theme.ts nodeCenter + 960x640 FIT scaling). */
async function nodePoint(page: Page, node: number): Promise<{ x: number; y: number }> {
  const box = await page.locator('canvas').first().boundingBox();
  if (!box) throw new Error('canvas bounding box not found');
  const col = node % 4;
  const row = Math.floor(node / 4);
  const gx = 306 + col * 116; // GRID_X(255) + col*(CELL+GAP) + CELL/2
  const gy = 201 + row * 116; // GRID_Y(150) + row*(CELL+GAP) + CELL/2
  return { x: box.x + (gx / 960) * box.width, y: box.y + (gy / 640) * box.height };
}

async function clickNode(page: Page, node: number): Promise<void> {
  const p = await nodePoint(page, node);
  await page.mouse.click(p.x, p.y);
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
  await expect(page.locator('#saved-note')).toContainText('Saved');

  await page.locator('#btn-results-board').click();
  await expect(page.locator('#board-list')).toContainText('ACE');

  // 4) The score persists after a full reload (localStorage).
  await page.reload();
  await expect(page.locator('#btn-board')).toBeVisible();
  await page.locator('#btn-board').click();
  await expect(page.locator('#board-list')).toContainText('ACE');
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
  // deciding), then a real press of the same key must score.
  await page.evaluate((k: string) => {
    window.dispatchEvent(
      new KeyboardEvent('keydown', { key: k, repeat: true, bubbles: true, cancelable: true }),
    );
  }, key);
  await page.waitForTimeout(600);
  const afterRepeat = await debugState(page);
  expect(afterRepeat.score).toBe(0);
  expect(afterRepeat.phase).toBe('deciding');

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
  await page.locator('#btn-start').click();
  const deciding = await waitForDeciding(page);
  await clickNode(page, deciding.challenge?.answer as number);
  await waitScoreAbove(page, 0);
});

test('pointer: touchscreen tap on the correct node still scores', async ({ browser }) => {
  const context = await browser.newContext({
    hasTouch: true,
    viewport: { width: 1280, height: 800 },
  });
  try {
    const page = await context.newPage();
    await page.goto('http://127.0.0.1:4173/?test=1');
    await page.locator('#btn-start').click();
    const deciding = await waitForDeciding(page);
    const p = await nodePoint(page, deciding.challenge?.answer as number);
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
    expect(styled.bodyBg).toBe('rgb(11, 14, 17)');
    expect(styled.kickerColor).toBe('rgb(31, 224, 205)');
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
