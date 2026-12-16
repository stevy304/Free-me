import { expect, test, type Browser, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expectCode } from './codes';

/**
 * Watching and community features in a real browser: like, save to collections, comment and reply, history,
 * reporting, a moderator removing the video, and the creator seeing the removal in Creator Hub.
 * Needs the API (MAIL_TRANSPORT=console, ADMIN_EMAILS containing admin@example.com, logging to E2E_API_LOG),
 * the media worker, the web app, and ffmpeg.
 */
const LOG = process.env.E2E_API_LOG ?? '';
const run = Date.now().toString(36);

const PHONE = { viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true };

async function signedIn(browser: Browser, email: string, returnTo = '/'): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto(`/login?returnTo=${encodeURIComponent(returnTo)}`);
  await page.getByLabel('Email address').fill(email);
  const code = expectCode(email);
  await page.getByRole('button', { name: 'Email me a sign-in code' }).click();
  await page.getByLabel('Sign-in code').fill(await code());
  await page.waitForURL((u) => u.pathname === returnTo.split('?')[0]);
  return page;
}

test('like, save, comment, history, report; a moderator removes the video; the creator sees why', async ({ browser }) => {
  test.skip(!LOG, 'Set E2E_API_LOG.');
  test.setTimeout(240_000);
  const title = `Lake at dawn ${run}`;
  const dir = mkdtempSync(join(tmpdir(), 'fm-e2e-'));
  const clip = join(dir, `${title}.mp4`);
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'life=size=640x360:rate=25:mold=10:ratio=0.3:seed=11', '-f', 'lavfi', '-i', 'sine=frequency=330:duration=5', '-c:v', 'libx264', '-preset', 'veryfast', '-c:a', 'aac', '-shortest', '-metadata', `comment=e2e ${run}`, clip]);

  // Creator publishes a video.
  const creator = await signedIn(browser, `lake.${run}@example.com`, '/channel/create');
  await creator.getByLabel('Name').fill('Lake Films');
  await creator.getByLabel('Handle').fill(`lake.${run}`);
  await expect(creator.getByLabel('Available')).toBeVisible();
  await creator.getByRole('button', { name: 'Create Space' }).click();
  await expect(creator.getByRole('heading', { name: 'Lake Films' })).toBeVisible();
  await creator.getByRole('button', { name: 'Create' }).click();
  await creator.getByRole('menuitem', { name: 'Upload video' }).click();
  await creator.locator('input[type=file]').setInputFiles(clip);
  await creator.getByText("No, it's not made for kids").click();
  await creator.locator('label').filter({ hasText: 'Everyone can find and watch it' }).click();
  await expect(creator.getByText(/Processing complete/)).toBeVisible({ timeout: 120_000 });
  await creator.getByRole('button', { name: 'Save' }).click();
  await expect(creator.getByText('Published')).toBeVisible();
  const videoId = await creator.evaluate(async (t) => {
    const r = await (await fetch('/api/hub/videos')).json();
    return (r.videos as Array<{ id: string; title: string }>).find((v) => v.title === t)!.id;
  }, title);

  // A viewer likes, saves, comments and replies.
  const viewer = await signedIn(browser, `fan.${run}@example.com`);
  const errors: string[] = [];
  viewer.on('pageerror', (e) => errors.push(e.message));
  await expect(async () => { await viewer.goto(`/watch?v=${videoId}`); await expect(viewer.getByRole('heading', { name: title })).toBeVisible({ timeout: 2000 }); }).toPass({ timeout: 30_000 });

  // Phones: menus open as sheets from the bottom, whole on screen (YouTube's pattern). Screenshots go with the results.
  const onScreen = async (page: Page, name: string) => {
    const box = (await page.getByRole('menu').boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(PHONE.viewport.width + 1);
    expect(box.y + box.height).toBeLessThanOrEqual(PHONE.viewport.height + 1);
    await page.screenshot({ path: test.info().outputPath(`${name}.png`) });
  };
  // The same accounts on a phone: their sessions are reused (a second sign-in code would be refused so soon).
  const onPhone = async (page: Page, path: string) => {
    const p = await (await browser.newContext({ ...PHONE, storageState: await page.context().storageState() })).newPage();
    await p.goto(path);
    return p;
  };
  const fanPhone = await onPhone(viewer, `/watch?v=${videoId}`);
  await fanPhone.getByRole('button', { name: 'More actions' }).click();
  await expect(fanPhone.getByRole('menu').getByRole('menuitem', { name: 'Report' })).toBeVisible();
  await onScreen(fanPhone, 'phone-watch-more');
  await fanPhone.getByRole('menu').getByRole('button', { name: 'Close' }).click();
  await expect(fanPhone.getByRole('menu')).toBeHidden();
  const creatorPhone = await onPhone(creator, '/');
  await creatorPhone.getByRole('button', { name: 'Create' }).click();
  await expect(creatorPhone.getByRole('menu', { name: 'Create' }).getByRole('menuitem', { name: 'Upload video' })).toBeVisible();
  await onScreen(creatorPhone, 'phone-create');
  // Upload video opens the Launchpad over the page, frosted (the page behind must not read through it).
  await creatorPhone.getByRole('menu', { name: 'Create' }).getByRole('menuitem', { name: 'Upload video' }).click();
  await expect(creatorPhone.getByRole('dialog', { name: 'Launchpad' })).toBeVisible();
  await creatorPhone.screenshot({ path: test.info().outputPath('phone-launchpad.png') });
  await fanPhone.context().close(); await creatorPhone.context().close();
  await viewer.getByRole('button', { name: /^Spark/ }).click();
  await expect(viewer.getByRole('button', { name: 'Spark (1)' })).toHaveAttribute('aria-pressed', 'true');

  await viewer.getByRole('button', { name: 'Save', exact: true }).click();
  const save = viewer.getByRole('dialog', { name: 'Keep in…' });
  await save.getByRole('checkbox', { name: /Kept/ }).click();
  await expect(save.getByRole('checkbox', { name: /Kept/ })).toHaveAttribute('aria-checked', 'true');
  await save.getByRole('button', { name: 'New collection' }).click();
  await save.getByLabel('Name').fill('Calm mornings');
  await save.getByRole('button', { name: 'Create' }).click();
  await expect(save.getByRole('checkbox', { name: /Calm mornings/ })).toHaveAttribute('aria-checked', 'true');
  await save.getByRole('button', { name: 'Close' }).click();
  await expect(viewer.getByRole('button', { name: 'Saved', exact: true })).toBeVisible();

  await viewer.getByLabel('Join the conversation…').fill('What a peaceful place.');
  await viewer.getByRole('button', { name: 'Post', exact: true }).click();
  await expect(viewer.getByText('What a peaceful place.')).toBeVisible();
  // Wide screens: the conversation is in the Comments card beside the video.
  await expect(viewer.getByRole('heading', { name: /^Comments\s*1$/ })).toBeVisible();
  await viewer.getByRole('button', { name: 'Reply' }).first().click();
  await viewer.getByLabel('Add a reply…').fill('Where was this filmed?');
  await viewer.getByRole('button', { name: 'Reply', exact: true }).last().click();
  await expect(viewer.getByText('Where was this filmed?')).toBeVisible();
  await expect(viewer.getByRole('heading', { name: /^Comments\s*2$/ })).toBeVisible();

  // Watching is remembered in History. Playwright's Chromium has no H.264 decoder, so the test sends the position
  // the way the player does after 10 seconds of playback.
  await viewer.evaluate(async (id) => { await fetch(`/api/videos/${id}/progress`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ seconds: 2 }) }); }, videoId);
  await expect(async () => {
    await viewer.goto('/trail');
    await expect(viewer.getByRole('heading', { name: title })).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 20_000 });
  await viewer.goto('/collections');
  await expect(viewer.getByText('Calm mornings')).toBeVisible();
  await viewer.goto('/collection/saved');
  await expect(viewer.getByRole('heading', { name: title })).toBeVisible();

  // The viewer reports it.
  await viewer.goto(`/watch?v=${videoId}`);
  await viewer.getByRole('button', { name: 'More actions' }).click();
  await viewer.getByRole('menuitem', { name: 'Report' }).click();
  const report = viewer.getByRole('dialog', { name: 'Report video' });
  await report.getByText('Spam or scam').click();
  await report.getByLabel('Details (optional)').fill('The description links to a fake giveaway.');
  await report.getByRole('button', { name: 'Report' }).click();
  await expect(viewer.getByRole('dialog', { name: 'Thanks for reporting' })).toBeVisible();

  // A moderator removes it.
  const admin = await signedIn(browser, 'admin@example.com', '/moderation');
  await expect(admin.getByRole('heading', { name: 'Moderation' })).toBeVisible();
  const item = admin.locator('article').filter({ hasText: title });
  await expect(item.getByText('The description links to a fake giveaway.')).toBeVisible();
  await item.getByRole('button', { name: 'Remove video' }).click();
  const decide = admin.getByRole('dialog', { name: 'Remove video' });
  await decide.getByLabel(/Reason the creator will read/).fill('Links to a scam in the description.');
  await decide.getByRole('button', { name: 'Confirm' }).click();
  await expect(admin.getByText('Nothing to review here.')).toBeVisible();

  // Gone for viewers, explained to the creator.
  await viewer.goto(`/watch?v=${videoId}`);
  await expect(viewer.getByRole('heading', { name: 'Video unavailable' })).toBeVisible();
  await expect(viewer.getByText('This video was removed for breaking the Community Guidelines.')).toBeVisible();
  await creator.goto('/hub?tab=notices');
  await expect(creator.getByText(title)).toBeVisible();
  await expect(creator.getByText('Links to a scam in the description.')).toBeVisible();
  await expect(creator.getByText('Community Guidelines strikes in the last 90 days')).toBeVisible();
  expect(errors).toEqual([]);
});
