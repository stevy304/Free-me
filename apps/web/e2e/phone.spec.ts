import { expect, test } from '@playwright/test';
import { expectCode } from './codes';

/**
 * Phones, signed in (the fullest header): every main page fits the screen with no sideways scrolling (a wider page
 * makes Chrome zoom the whole page out, leaving an empty strip on the right), and the header is icons only, like
 * YouTube's. Screenshots are saved with the test results.
 */
const LOG = process.env.E2E_API_LOG ?? '';
const run = Date.now().toString(36);

test('signed in on a small phone: every main page fits the screen and the header is icons only', async ({ browser }) => {
  test.skip(!LOG, 'Set E2E_API_LOG.');
  const page = await (await browser.newContext({ viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true })).newPage();
  const email = `phone.${run}@example.com`;
  await page.goto('/login?returnTo=%2F');
  await page.getByLabel('Email address').fill(email);
  const code = expectCode(email);
  await page.getByRole('button', { name: 'Email me a sign-in code' }).click();
  await page.getByLabel('Sign-in code').fill(await code());
  await page.waitForURL((u) => u.pathname === '/');

  const header = page.locator('header').first();
  await expect(header.getByRole('button', { name: /Notifications/ })).toBeVisible();
  // Premium is in the account menu on phones, as on YouTube: no Upgrade button squeezing the header.
  await expect(header.getByRole('link', { name: 'Upgrade' })).toBeHidden();

  // Tapping the dock: the next page (or its loading screen) is on screen at once, and going back to a page opened
  // a moment ago is instant (kept 30 s). Times go in the report.
  const dock = page.getByRole('navigation', { name: 'Main' }).last();
  const tap = async (name: string, path: string) => {
    const start = Date.now();
    await dock.getByRole('link', { name }).click();
    await page.waitForURL((u) => u.pathname === path);
    await expect(dock.getByRole('link', { name })).toHaveAttribute('aria-current', 'page');
    const ms = Date.now() - start;
    test.info().annotations.push({ type: 'timing', description: `${name}: ${ms} ms` });
    console.log(`tap ${name} → ${path}: ${ms} ms`);
    return ms;
  };
  await page.waitForLoadState('networkidle');
  await tap('Following', '/following');
  await tap('Home', '/');
  await tap('Following', '/following');
  expect(await tap('Home', '/'), 'back to a page opened a moment ago').toBeLessThan(1500);

  for (const path of ['/', '/explore', '/following', '/trail', '/premium', '/settings']) {
    await page.goto(path);
    await page.waitForLoadState('networkidle');
    const { scroll, inner, widest } = await page.evaluate(() => {
      // The widest element, to name the culprit when a page does not fit.
      let widest = '';
      let right = window.innerWidth;
      // Rows that scroll sideways on purpose (the Moments ribbon, chips) hold their overflow: not counted.
      const contained = (el: Element) => { for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) if (getComputedStyle(p).overflowX !== 'visible') return true; return false; };
      for (const el of document.body.querySelectorAll('*')) {
        const r = el.getBoundingClientRect();
        if (r.right <= right + 1 || contained(el)) continue;
        if (r.width && r.right > right + 1 && getComputedStyle(el).position !== 'fixed') { right = r.right; widest = `${el.tagName.toLowerCase()}.${String(el.className).slice(0, 80)}`; }
      }
      return { scroll: document.documentElement.scrollWidth, inner: window.innerWidth, widest };
    });
    await page.screenshot({ path: test.info().outputPath(`phone${path.replace(/\//g, '-') || '-home'}.png`) });
    expect(widest, `${path}: an element reaches past the right edge`).toBe('');
    expect(scroll, `${path}: page is wider than the phone`).toBeLessThanOrEqual(inner);
  }
});

/**
 * Dark theme (the system setting): menus are frosted glass you can read. Their background must be mostly opaque, as
 * the see-through panels were before (the page showed through behind the text), and blurred.
 */
test('dark theme: the notifications panel and account menu are readable glass', async ({ browser }) => {
  test.skip(!LOG, 'Set E2E_API_LOG.');
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 }, colorScheme: 'dark' })).newPage();
  const email = `dark.${run}@example.com`;
  await page.goto('/login?returnTo=%2F');
  await page.getByLabel('Email address').fill(email);
  const code = expectCode(email);
  await page.getByRole('button', { name: 'Email me a sign-in code' }).click();
  await page.getByLabel('Sign-in code').fill(await code());
  await page.waitForURL((u) => u.pathname === '/');
  await expect(page.locator('html')).toHaveClass(/\bdark\b/);

  const glass = (el: Element) => {
    const s = getComputedStyle(el);
    const v = s.backgroundColor.match(/[\d.]+/g) ?? [];
    return { alpha: v.length === 4 ? Number(v[3]) : 1, blur: s.backdropFilter.includes('blur') };
  };
  const header = page.locator('header').first();
  await header.getByRole('button', { name: /Notifications/ }).click();
  const panel = page.getByRole('dialog', { name: 'Notifications' });
  await expect(panel).toBeVisible();
  const n = await panel.evaluate(glass);
  await page.screenshot({ path: test.info().outputPath('dark-notifications.png') });
  expect(n.alpha, 'notifications panel background is too see-through').toBeGreaterThanOrEqual(0.6);
  expect(n.blur).toBe(true);
  await header.getByRole('button', { name: /Notifications/ }).click();
  await expect(panel).toBeHidden();

  await header.getByRole('button', { name: 'Account menu' }).click();
  const menu = page.getByRole('menu').first();
  await expect(menu).toBeVisible();
  const m = await menu.evaluate(glass);
  await page.screenshot({ path: test.info().outputPath('dark-account-menu.png') });
  expect(m.alpha, 'account menu background is too see-through').toBeGreaterThanOrEqual(0.6);
  expect(m.blur).toBe(true);
});
