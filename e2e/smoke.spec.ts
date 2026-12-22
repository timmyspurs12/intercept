import { expect, test, type Page } from '@playwright/test';

/**
 * Browser smoke tests for the full booth loop. The game exposes a tiny
 * state hook (`window.__intercept`) only when loaded with `?test=1`
 * (or in dev builds), which lets the test answer calls via real keyboard
 * presses against a known challenge instead of guessing pixels.
 */

const KEYS = '1234qwerasdfzxcv';

interface DebugState {
  phase: string;
  score: number;
  integrity: number;
  challenge: { answer: number } | null;
}

async function debugState(page: Page): Promise<DebugState> {
  return page.evaluate(() => {
    const hook = (window as unknown as { __intercept?: { getState: () => DebugState } })
      .__intercept;
    if (!hook) throw new Error('__intercept hook missing — load with ?test=1');
    return hook.getState();
  });
}

async function waitForDeciding(page: Page): Promise<DebugState> {
  await page.waitForFunction(
    () =>
      (window as unknown as { __intercept?: { getState: () => DebugState } }).__intercept
        ?.getState().phase === 'deciding',
    undefined,
    { timeout: 20_000, polling: 150 },
  );
  return debugState(page);
}

async function pressNode(page: Page, node: number): Promise<void> {
  const key = KEYS.charAt(node);
  if (!key) throw new Error(`No key mapped for node ${node}`);
  await page.keyboard.press(key);
}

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
  await page.waitForFunction(
    () =>
      ((window as unknown as { __intercept?: { getState: () => DebugState } }).__intercept
        ?.getState()?.score ?? 0) > 0,
    undefined,
    { timeout: 10_000, polling: 150 },
  );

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

test('spectator leaderboard route renders', async ({ page }) => {
  await page.goto('/#/leaderboard');
  await expect(page.locator('#screen-spectator')).toBeVisible();
  await expect(page.locator('#spectator-list')).toBeVisible();
});

test('offline reload works after the service worker caches the shell', async ({
  page,
  context,
}) => {
  await page.goto('/');
  await expect(page.locator('#btn-start')).toBeVisible();
  // Wait until the service worker controls the page and has cached assets.
  await page.evaluate(async () => {
    const registration = await navigator.serviceWorker.ready;
    if (!registration.active) throw new Error('Service worker not active');
    // Give runtime cache population a moment to finish.
    await new Promise((resolve) => setTimeout(resolve, 1000));
  });

  await context.setOffline(true);
  await page.reload();
  await expect(page.locator('#screen-title')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('#btn-start')).toBeVisible();
  await context.setOffline(false);
});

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

test('reduced motion: a full call still registers with prefers-reduced-motion (S8)', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/?test=1');
  await page.locator('#btn-start').click();
  const deciding = await waitForDeciding(page);
  await pressNode(page, deciding.challenge?.answer as number);
  await page.waitForFunction(
    () =>
      ((window as unknown as { __intercept?: { getState: () => DebugState } }).__intercept
        ?.getState()?.score ?? 0) > 0,
    undefined,
    { timeout: 10_000, polling: 150 },
  );
});
