import { expect, test } from '@playwright/test';

/**
 * Opens like a chat app: once a main page has been seen, opening it again shows the kept copy at once (public/sw.js),
 * even with no connection, and then brings it up to date. Pages never seen still need the network.
 */
test('a main page opened before opens again at once from the kept copy, even offline', async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto('/explore');
  // The service worker takes over, then a visit leaves a copy of the page.
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await expect.poll(() => page.evaluate(async () => !!(await caches.match(location.href))), { timeout: 10_000 }).toBe(true);

  await context.setOffline(true);
  const started = Date.now();
  await page.goto('/explore');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByText('You are offline')).toBeHidden();
  console.log(`explore from the kept copy: ${Date.now() - started} ms`);

  // A page never opened: the friendly offline page.
  await page.goto('/premium').catch(() => undefined);
  await expect(page.getByText('You are offline')).toBeVisible();
  await context.close();
});
