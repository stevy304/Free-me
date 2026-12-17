import request from 'supertest';
import { makeApp, resetDb, signIn, WEB } from './helpers';
import { costMeter, DEFAULT_GB_PER_HOUR, kbpsAt } from '../src/admin/costs.controller';

// The cost meter: this month's spend (server, storage, delivery) from watch time and what players showed, against a budget.
let ctx: Awaited<ReturnType<typeof makeApp>>;
beforeAll(async () => { ctx = await makeApp({ redis: false, adminEmails: ['admin@example.com'] }); });
beforeEach(async () => { await resetDb(ctx.prisma); ctx.mail.outbox.length = 0; await ctx.clearLimits(); });
afterAll(async () => { await ctx.app.close(); });

test('bitrate by picture height follows the ladder (with audio)', () => {
  expect(kbpsAt(360)).toBe(928);
  expect(kbpsAt(144)).toBe(224);
  expect(kbpsAt(420)).toBeCloseTo((928 + 1528) / 2, 5);
  expect(DEFAULT_GB_PER_HOUR).toBeCloseTo(0.4176, 4);
});

test('admins see spend against the budget, change the prices, and get warned before it is passed', async () => {
  const admin = await signIn(ctx.http, ctx.mail, 'admin@example.com');
  const viewer = await signIn(ctx.http, ctx.mail, 'viewer@example.com');
  await viewer.agent.get('/api/admin/costs').expect(403);
  await request(ctx.http).get('/api/admin/costs').expect(401);

  const empty = (await admin.agent.get('/api/admin/costs').expect(200)).body;
  expect(empty.settings).toEqual({ budgetUsd: 50, fixedUsd: 20, storageUsdPerGb: 0.015, deliveryUsdPerGb: 0.01 });
  expect(empty).toMatchObject({ watchHours: 0, deliveryGb: 0, costPerHourUsd: null, level: 'ok', usd: { projected: 20, delivery: 0 } });

  // 100 hours watched, players showing 360p; 200 GB stored.
  const ch = (await admin.agent.post('/api/channels').set('Origin', WEB).send({ handle: 'costs', name: 'Costs' }).expect(201)).body.channel;
  const v = await ctx.prisma.video.create({ data: { channelId: ch.id, title: 'Episode', durationSeconds: 600, status: 'READY', visibility: 'PUBLIC', sourceSizeBytes: 100_000_000_000n } });
  await ctx.prisma.videoRendition.create({ data: { videoId: v.id, resolution: '360p', width: 640, height: 360, bitrateKbps: 800, playlistKey: 'hls/360/index.m3u8', fileSizeBytes: 100_000_000_000n } });
  const day = new Date(); day.setUTCHours(0, 0, 0, 0);
  await ctx.prisma.videoDailyStat.create({ data: { videoId: v.id, day, views: 600, watchSeconds: 360_000n } });
  await ctx.prisma.qoeHourly.create({ data: { hour: new Date(Math.floor(Date.now() / 3_600_000) * 3_600_000), country: 'RW', codec: 'h264', device: 'phone', network: '4g', sessions: 600, startupBuckets: [600, 0, 0, 0, 0, 0, 0, 0], playedSeconds: 360_000n, qualitySeconds: 360_000n * 360n } });

  const m = await costMeter(ctx.prisma);
  expect(m).toMatchObject({ watchHours: 100, avgHeight: 360, storageGb: 200, gbPerHour: 0.418, deliveryGb: 41.8 });
  expect(m.usd.storage).toBe(3);
  expect(m.usd.delivery).toBeCloseTo(0.42, 2);
  expect(m.costPerHourUsd).toBeGreaterThan(0);

  // A tight budget: projected spend passes 80% of it, then all of it.
  await admin.agent.put('/api/admin/costs').set('Origin', WEB).send({ budgetUsd: 0 }).expect(400);
  const near = (await admin.agent.put('/api/admin/costs').set('Origin', WEB).send({ budgetUsd: 25, fixedUsd: 18, storageUsdPerGb: 0.015, deliveryUsdPerGb: 0 }).expect(200)).body;
  expect(near).toMatchObject({ level: 'near', usd: { projected: 21 }, headroomHours: null });
  const over = (await admin.agent.put('/api/admin/costs').set('Origin', WEB).send({ budgetUsd: 20, fixedUsd: 18, storageUsdPerGb: 0.015, deliveryUsdPerGb: 0 }).expect(200)).body;
  expect(over.level).toBe('over');
  expect((await admin.agent.get('/api/admin/overview').expect(200)).body.costs).toMatchObject({ level: 'over', settings: { budgetUsd: 20 } });
});
