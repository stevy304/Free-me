import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeApp, resetDb, signIn, WEB } from './helpers';
import { loadConfig } from '../src/config/config';

// Each Space keeps up to STORAGE_QUOTA_GB (Premium: STORAGE_QUOTA_PREMIUM_GB); an upload that would go over is
// refused before it starts, so storage, the cost that grows for ever, stays bounded.
const dir = mkdtempSync(join(tmpdir(), 'freeme-quota-'));
let ctx: Awaited<ReturnType<typeof makeApp>>;
beforeAll(async () => { ctx = await makeApp({ redis: false, storageDir: join(dir, 'storage'), env: { STORAGE_QUOTA_GB: '1', STORAGE_QUOTA_PREMIUM_GB: '3' } }); });
beforeEach(async () => { await resetDb(ctx.prisma); ctx.mail.outbox.length = 0; await ctx.clearLimits(); });
afterAll(async () => { await ctx.app.close(); rmSync(dir, { recursive: true, force: true }); });

const start = (agent: any, sizeBytes: number) => agent.post('/api/uploads').set('Origin', WEB).send({ fileName: 'moment.mp4', sizeBytes, moment: true });

test('settings: 50 GB per Space and 500 GB with Premium by default; 0 means no limit', () => {
  const base = { NODE_ENV: 'test', DATABASE_URL: 'postgresql://x', SESSION_SECRET: 'test-session-secret-0123456789-abcdefghijklmnop' };
  expect(loadConfig(base).media).toMatchObject({ storageQuotaBytes: 50e9, storageQuotaPremiumBytes: 500e9 });
  expect(loadConfig({ ...base, STORAGE_QUOTA_GB: '0' }).media.storageQuotaBytes).toBe(0);
});

test('a Space is refused an upload that would go over its storage, and Premium gives more room', async () => {
  const c = await signIn(ctx.http, ctx.mail, 'kivu@example.com');
  await c.agent.post('/api/channels').set('Origin', WEB).send({ handle: 'kivu', name: 'Kivu' }).expect(201);

  await start(c.agent, 600e6).expect(201); // an upload in progress counts at its declared size
  expect((await c.agent.get('/api/hub/videos/storage').expect(200)).body).toEqual({ usedBytes: 600e6, quotaBytes: 1e9 });

  const refused = await start(c.agent, 500e6).expect(413);
  expect(refused.body).toMatchObject({ code: 'STORAGE_FULL', usedBytes: 600e6, quotaBytes: 1e9 });
  expect(refused.body.message).toMatch(/keeps up to 1\.0 GB.*get Premium/);

  // Renditions count too.
  const v = await ctx.prisma.video.findFirstOrThrow({ where: { channel: { handle: 'kivu' } } });
  await ctx.prisma.videoRendition.create({ data: { videoId: v.id, resolution: '480p', width: 480, height: 854, bitrateKbps: 1000, playlistKey: 'hls/480/index.m3u8', fileSizeBytes: 100_000_000n } });
  expect((await c.agent.get('/api/hub/videos/storage').expect(200)).body.usedBytes).toBe(700e6);

  await ctx.prisma.user.update({ where: { email: 'kivu@example.com' }, data: { premiumUntil: new Date(Date.now() + 30 * 864e5) } });
  await ctx.clearLimits();
  await start(c.agent, 500e6).expect(201);
  expect((await c.agent.get('/api/hub/videos/storage').expect(200)).body).toEqual({ usedBytes: 1.2e9, quotaBytes: 3e9 });
});
