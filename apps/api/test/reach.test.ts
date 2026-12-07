import request from 'supertest';
import { makeApp, resetDb, signIn, WEB } from './helpers';
import { RedisService } from '../src/database/redis.service';
import { ReachCounter, attribution } from '../src/media/sources';
import { sourceFromPath } from '../../web/src/lib/reach';

// Reach, like YouTube Studio (media/sources.ts): impressions, the impressions click-through rate and traffic sources.
let ctx: Awaited<ReturnType<typeof makeApp>>;
const CHROME = 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36';
beforeAll(async () => { ctx = await makeApp({ adminEmails: ['admin@example.com'], env: { VIEWS_ALLOW_AUTOMATED: 'false' } }); });
beforeEach(async () => { await resetDb(ctx.prisma); ctx.mail.outbox.length = 0; await ctx.clearLimits(); });
afterAll(async () => { await ctx.app.close(); });

const today = () => new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`);
const redis = () => ctx.app.get(RedisService).client!;
const flush = () => new ReachCounter(ctx.prisma as never, redis()).flush();

async function creator(handle: string) {
  const c = await signIn(ctx.http, ctx.mail, `${handle}@example.com`, { 'User-Agent': CHROME });
  const ch = (await c.agent.post('/api/channels').set('Origin', WEB).set('User-Agent', CHROME).send({ handle, name: handle }).expect(201)).body.channel;
  const video = (title: string, durationSeconds = 200) => ctx.prisma.video.create({ data: { channelId: ch.id, title, durationSeconds, status: 'READY', visibility: 'PUBLIC', mediaLocation: 'PUBLIC', publishedAt: new Date(), safetyCheckedAt: new Date(), hlsMasterKey: 'hls/master.m3u8' } });
  return { ...c, ch, video };
}
const impress = (agent: any, items: object[], ua = CHROME) => agent.post('/api/videos/impressions').set('Origin', WEB).set('User-Agent', ua).send({ items }).expect(200).then((r: any) => r.body);

test('the source of a view is one of the known ones; reasons and places only for cards', () => {
  expect(attribution({ source: 'search', reason: 'related', position: 3 })).toEqual({ source: 'search', reason: 'related', position: 3 });
  expect(attribution({ source: 'for-you', reason: 'made-up', position: 400 })).toEqual({ source: 'for-you', reason: 'none', position: 50 });
  expect(attribution({ source: 'external', reason: 'topic', position: 2 })).toEqual({ source: 'external', reason: 'none', position: 0 });
  expect(attribution({ source: 'evil' })).toEqual({ source: 'direct', reason: 'none', position: 0 });
  expect(attribution(null).source).toBe('direct');
});

test('the web app names the source of a list from its page', () => {
  expect(sourceFromPath('/')).toBe('home');
  expect(sourceFromPath('/watch')).toBe('related');
  expect(sourceFromPath('/results')).toBe('search');
  expect(sourceFromPath('/following')).toBe('subscriptions');
  expect(sourceFromPath('/@lake')).toBe('channel');
  expect(sourceFromPath('/channel/create')).toBeNull();
  expect(sourceFromPath('/trail')).toBe('history');
  expect(sourceFromPath('/hub')).toBeNull();
});

test('impressions count once per viewer, video and place each hour; bots and unknown places are not counted', async () => {
  const c = await creator('lake');
  const a = await c.video('Lake'); const b = await c.video('Drums');
  const viewer = request.agent(ctx.http);
  expect(await impress(viewer, [
    { videoId: a.id, source: 'for-you', reason: 'trending', position: 1 },
    { videoId: b.id, source: 'for-you', reason: 'new', position: 2 },
    { videoId: a.id, source: 'search', position: 4 },
    { videoId: a.id, source: 'external' }, // not a card: no impression
    { videoId: a.id, source: 'nowhere' }, // unknown: "direct", not a card
  ])).toEqual({ counted: 3 });
  // Seen again within the hour: not counted again.
  expect(await impress(viewer, [{ videoId: a.id, source: 'for-you', reason: 'trending', position: 1 }])).toEqual({ counted: 0 });
  // Another viewer (another browser) counts.
  expect(await impress(request.agent(ctx.http), [{ videoId: a.id, source: 'for-you', reason: 'trending', position: 1 }], `${CHROME} Other`)).toEqual({ counted: 1 });
  // Scripts and crawlers: nothing.
  expect(await impress(request.agent(ctx.http), [{ videoId: b.id, source: 'home' }], 'curl/8.4')).toEqual({ counted: 0 });
  await request(ctx.http).post('/api/videos/impressions').set('Origin', WEB).set('User-Agent', CHROME).send({ items: [{ videoId: 'not-a-uuid', source: 'home' }] }).expect(400);

  await flush();
  const rows = await ctx.prisma.videoSourceStat.findMany({ orderBy: [{ videoId: 'asc' }, { source: 'asc' }] });
  const of = (id: string, source: string) => rows.find((r) => r.videoId === id && r.source === source);
  expect(of(a.id, 'for-you')).toMatchObject({ day: today(), impressions: 2, views: 0 });
  expect(of(a.id, 'search')).toMatchObject({ impressions: 1 });
  expect(of(b.id, 'for-you')).toMatchObject({ impressions: 1 });
  expect(of(b.id, 'home')).toBeUndefined();
  const feed = await ctx.prisma.feedStat.findMany();
  expect(feed.find((f) => f.source === 'for-you' && f.reason === 'trending' && f.position === 1)).toMatchObject({ impressions: 2 });
  expect(feed.find((f) => f.source === 'search' && f.reason === 'none' && f.position === 4)).toMatchObject({ impressions: 1 });
  // A second flush adds nothing.
  expect(await flush()).toBe(0);
});

test('a view and its later watch time are credited to where the viewer found the video; Creator Hub shows reach, click-through rate and sources', async () => {
  const c = await creator('lake');
  const a = await c.video('Lake', 200);
  const fan = await signIn(ctx.http, ctx.mail, 'fan@example.com', { 'User-Agent': CHROME });
  await impress(fan.agent, [{ videoId: a.id, source: 'for-you', reason: 'related', position: 2 }]);
  await impress(request.agent(ctx.http), [{ videoId: a.id, source: 'for-you', reason: 'related', position: 2 }], `${CHROME} B`);
  await impress(request.agent(ctx.http), [{ videoId: a.id, source: 'for-you', reason: 'related', position: 2 }], `${CHROME} C`);
  await impress(request.agent(ctx.http), [{ videoId: a.id, source: 'for-you', reason: 'related', position: 2 }], `${CHROME} D`);

  // The fan opens it from "For you": the view (40 s) and then 50 s more of watching go to For you.
  expect((await fan.agent.post(`/api/videos/${a.id}/views`).set('Origin', WEB).set('User-Agent', CHROME).send({ watchedSeconds: 40, source: 'for-you', reason: 'related', position: 2 }).expect(200)).body).toMatchObject({ counted: true });
  const fanUser = await ctx.prisma.user.findUniqueOrThrow({ where: { email: 'fan@example.com' } });
  await redis().hset(`fm:beat:${a.id}:u:${fanUser.id}`, 'at', String(Date.now() - 60_000)); // a minute of real time has passed
  expect((await fan.agent.post(`/api/videos/${a.id}/watch`).set('Origin', WEB).set('User-Agent', CHROME).send({ watchedSeconds: 50 }).expect(200)).body).toEqual({ seconds: 50 });
  // Someone from another site; and an older app that sends no source ("other").
  await request(ctx.http).post(`/api/videos/${a.id}/views`).set('Origin', WEB).set('User-Agent', `${CHROME} E`).send({ watchedSeconds: 30, source: 'external' }).expect(200);
  await request(ctx.http).post(`/api/videos/${a.id}/views`).set('Origin', WEB).set('User-Agent', `${CHROME} F`).send({ watchedSeconds: 30 }).expect(200);
  await flush();
  const { ViewCounter } = await import('../src/media/views');
  await new ViewCounter(ctx.prisma as never, redis()).flush();

  expect(await ctx.prisma.videoSourceStat.findUnique({ where: { videoId_day_source: { videoId: a.id, day: today(), source: 'for-you' } } }))
    .toMatchObject({ impressions: 4, views: 1, watchSeconds: 90n });
  expect(await ctx.prisma.feedStat.findUnique({ where: { day_source_reason_position: { day: today(), source: 'for-you', reason: 'related', position: 2 } } }))
    .toMatchObject({ impressions: 4, views: 1, watchSeconds: 90n });

  const s = (await c.agent.get('/api/hub/stats?days=7').set('User-Agent', CHROME).expect(200)).body;
  expect(s.totals).toMatchObject({ views: 3, watchSeconds: 150 });
  expect(s.reach).toMatchObject({ impressions: 4, viewsFromImpressions: 1, clickThroughRate: 25 });
  expect(s.reach.sources).toEqual([
    { source: 'for-you', impressions: 4, views: 1, watchSeconds: 90, averageViewSeconds: 90, clickThroughRate: 25 },
    { source: 'external', impressions: 0, views: 1, watchSeconds: 30, averageViewSeconds: 30, clickThroughRate: null },
    { source: 'other', impressions: 0, views: 1, watchSeconds: 30, averageViewSeconds: 30, clickThroughRate: null },
  ]);
  const one = (await c.agent.get(`/api/hub/videos/${a.id}/stats?days=7`).set('User-Agent', CHROME).expect(200)).body;
  expect(one.reach).toMatchObject({ impressions: 4, clickThroughRate: 25 });
  // 150 s over 3 views of a 200 s video: 50 s on average, 25% (YouTube's "average percentage viewed").
  expect(one.period).toMatchObject({ views: 3, watchSeconds: 150, averageViewSeconds: 50, averagePercentViewed: 25 });
});

test('the feed report for tuning recommendations: administrators only, by source, "For you" reason and position', async () => {
  const day = today();
  await ctx.prisma.feedStat.createMany({ data: [
    { day, source: 'for-you', reason: 'related', position: 1, impressions: 100, views: 20, watchSeconds: 2000n },
    { day, source: 'for-you', reason: 'new', position: 6, impressions: 50, views: 2, watchSeconds: 100n },
    { day, source: 'for-you', reason: 'related', position: 7, impressions: 50, views: 5, watchSeconds: 500n },
    { day, source: 'search', reason: 'none', position: 1, impressions: 10, views: 5, watchSeconds: 300n },
  ] });
  const someone = await signIn(ctx.http, ctx.mail, 'someone@example.com', { 'User-Agent': CHROME });
  await someone.agent.get('/api/admin/recommendations/report').expect(403);
  const admin = await signIn(ctx.http, ctx.mail, 'admin@example.com', { 'User-Agent': CHROME });
  await admin.agent.get('/api/admin/recommendations/report?days=200').expect(400);
  const r = (await admin.agent.get('/api/admin/recommendations/report?days=7').expect(200)).body;
  expect(r.bySource).toEqual([
    { source: 'for-you', impressions: 200, views: 27, watchSeconds: 2600, clickThroughRate: 13.5, watchSecondsPerImpression: 13, averageViewSeconds: 96 },
    { source: 'search', impressions: 10, views: 5, watchSeconds: 300, clickThroughRate: 50, watchSecondsPerImpression: 30, averageViewSeconds: 60 },
  ]);
  expect(r.forYou.byReason.map((x: any) => [x.reason, x.impressions, x.clickThroughRate])).toEqual([['related', 150, 16.7], ['new', 50, 4]]);
  expect(r.forYou.byPosition.map((x: any) => [x.position, x.impressions, x.views])).toEqual([['1', 100, 20], ['5-8', 100, 7]]);
});
