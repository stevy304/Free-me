import { makeApp, resetDb, signIn, WEB } from './helpers';
import { monthOf, poolShares } from '../src/engagement/sparks';

// Sparks (engagement/sparks.ts): a monthly allowance per account, a limit per Space, and the monthly community pool
// split by watch time, valid Sparks and valid views.
const W = { watch: 6000, sparks: 2500, views: 1500 };

describe('community pool split (pure)', () => {
  test('each measure gives its weight; the whole pool is always shared', () => {
    const s = poolShares(10_000n, [
      { channelId: 'a', watchSeconds: 3n, sparks: 2n, views: 1n },
      { channelId: 'b', watchSeconds: 1n, sparks: 1n, views: 3n },
    ], W);
    expect(s.a + s.b).toBe(10_000n);
    // a: 0.6 × 3/4 + 0.25 × 2/3 + 0.15 × 1/4 = 0.654…
    expect(s.a).toBe(6542n);
  });

  test('a measure nobody has (no Sparks at all) passes its weight to the others', () => {
    const s = poolShares(1000n, [
      { channelId: 'a', watchSeconds: 1n, sparks: 0n, views: 1n },
      { channelId: 'b', watchSeconds: 1n, sparks: 0n, views: 1n },
    ], W);
    expect(s).toEqual({ a: 500n, b: 500n });
    expect(poolShares(1000n, [], W)).toEqual({});
  });
});

describe('Sparks, end to end', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  beforeAll(async () => {
    ctx = await makeApp({ adminEmails: ['admin@example.com'], env: { SPARKS_FREE_PER_MONTH: '10', SPARKS_PER_CREATOR_MONTH: '4', COMMUNITY_POOL_CREATOR_PERCENT: '50' } });
  });
  beforeEach(async () => { await resetDb(ctx.prisma); ctx.mail.outbox.length = 0; await ctx.clearLimits(); });
  afterAll(async () => { await ctx.app.close(); });

  const DAY = 86_400_000;
  async function space(email: string, handle: string) {
    const c = await signIn(ctx.http, ctx.mail, email);
    const ch = (await c.agent.post('/api/channels').set('Origin', WEB).send({ handle, name: handle }).expect(201)).body.channel;
    return { agent: c.agent, channelId: ch.id as string };
  }
  const video = (channelId: string) => ctx.prisma.video.create({ data: {
    channelId, title: 'A video', durationSeconds: 300, status: 'READY', visibility: 'PUBLIC', mediaLocation: 'PUBLIC', publishedAt: new Date(), safetyCheckedAt: new Date(), hlsMasterKey: 'hls/master.m3u8' } });

  test('the Spark button spends one of the month\'s Sparks and gives it back; sending more stops at the limit for one Space', async () => {
    const a = await space('a@example.com', 'spacea');
    const b = await space('b@example.com', 'spaceb');
    const [va, vb, own] = [await video(a.channelId), await video(b.channelId), await video(a.channelId)];
    const viewer = (await signIn(ctx.http, ctx.mail, 'viewer@example.com')).agent;

    expect((await viewer.get('/api/me/sparks').expect(200)).body).toMatchObject({ allowance: 10, used: 0, left: 10, perSpace: 4 });
    const liked = (await viewer.put(`/api/videos/${va.id}/reaction`).set('Origin', WEB).send({ value: 'like' }).expect(200)).body;
    expect(liked).toMatchObject({ likeCount: 1, sparks: { given: 1, left: 9, reason: 'ok' } });
    await viewer.put(`/api/videos/${va.id}/reaction`).set('Origin', WEB).send({ value: 'none' }).expect(200);
    expect((await viewer.get('/api/me/sparks').expect(200)).body.left).toBe(10);

    // 10 asked, 4 given: the most one account gives one Space in a month.
    expect((await viewer.post(`/api/videos/${va.id}/sparks`).set('Origin', WEB).send({ amount: 10 }).expect(200)).body).toMatchObject({ given: 4, left: 6, toThisSpace: 4, reason: 'ok' });
    expect((await viewer.post(`/api/videos/${va.id}/sparks`).set('Origin', WEB).send({ amount: 1 }).expect(200)).body).toMatchObject({ given: 0, reason: 'space-limit' });
    // The Spark button still works as a like, without a Spark.
    expect((await viewer.put(`/api/videos/${va.id}/reaction`).set('Origin', WEB).send({ value: 'like' }).expect(200)).body).toMatchObject({ likeCount: 1, sparks: { given: 0, reason: 'space-limit' } });
    // Another Space: what is left of the month.
    expect((await viewer.post(`/api/videos/${vb.id}/sparks`).set('Origin', WEB).send({ amount: 4 }).expect(200)).body).toMatchObject({ given: 4, left: 2 });
    // Own videos get none.
    expect((await a.agent.post(`/api/videos/${own.id}/sparks`).set('Origin', WEB).send({ amount: 3 }).expect(200)).body).toMatchObject({ given: 0, reason: 'own' });
    await viewer.post(`/api/videos/${vb.id}/sparks`).set('Origin', WEB).send({ amount: 0 }).expect(400);
    // The creator's dashboard: what the Space received this month, from whom (a count), and on which video.
    expect((await a.agent.get('/api/hub/sparks').expect(200)).body).toMatchObject({ thisMonth: 4, lastMonth: 0, allTime: 4, supporters: 1, topVideos: [{ id: va.id, sparks: 4 }], lastPool: null });
    expect((await b.agent.get('/api/hub/sparks').expect(200)).body.series.reduce((n: number, d: { sparks: number }) => n + d.sparks, 0)).toBe(4);
  });

  test('a month\'s money is shared by watch time, valid Sparks and views, once; fake or unwatched Sparks earn nothing', async () => {
    const a = await space('a@example.com', 'spacea');
    const b = await space('b@example.com', 'spaceb');
    const c = await space('c@example.com', 'spacec'); // not monetised: not paid
    for (const s of [a, b]) await ctx.prisma.creatorEligibility.upsert({ where: { channelId: s.channelId }, create: { channelId: s.channelId, isEligible: true, appliedForMonetization: true, approvedAt: new Date() }, update: { isEligible: true } });
    await ctx.prisma.creatorEligibility.updateMany({ where: { channelId: c.channelId }, data: { isEligible: false } });
    const [va, vb, vc] = [await video(a.channelId), await video(b.channelId), await video(c.channelId)];
    const month = monthOf(new Date(monthOf().getTime() - DAY)); // last month
    const mid = new Date(month.getTime() + 10 * DAY);
    await ctx.prisma.videoDailyStat.createMany({ data: [
      { videoId: va.id, day: mid, views: 100, watchSeconds: 30 * 3600 },
      { videoId: vb.id, day: mid, views: 300, watchSeconds: 10 * 3600 },
      { videoId: vc.id, day: mid, views: 999, watchSeconds: 99 * 3600 },
    ] });
    const giver = async (email: string, ageDays: number, watched: string[]) => {
      const u = await ctx.prisma.user.create({ data: { email, createdAt: new Date(mid.getTime() - ageDays * DAY) } });
      for (const videoId of watched) await ctx.prisma.watchHistory.create({ data: { userId: u.id, videoId, progressSeconds: 60 } });
      return u.id;
    };
    const gift = (userId: string, v: { id: string; channelId: string }, amount: number) => ctx.prisma.sparkGift.create({ data: { userId, videoId: v.id, channelId: v.channelId, amount, month, createdAt: mid } });
    await gift(await giver('fan1@example.com', 30, [va.id]), va, 10);  // counts 4 (limit for one Space)
    await gift(await giver('fan2@example.com', 30, [vb.id]), vb, 2);   // counts 2
    await gift(await giver('new@example.com', 1, [vb.id]), vb, 5);     // account too new: 0
    await gift(await giver('nowatch@example.com', 30, []), vb, 5);     // never watched it: 0

    const admin = (await signIn(ctx.http, ctx.mail, 'admin@example.com')).agent;
    const label = month.toISOString().slice(0, 7);
    const preview = (await admin.post('/api/admin/billing/community-pool').set('Origin', WEB).send({ month: label, usdCents: 10_000, source: 'adsense', preview: true }).expect(200)).body;
    // Pool 50% of $100. a: 0.6 × 30/40 + 0.25 × 4/6 + 0.15 × 100/400 = 0.654…; b the rest.
    expect(preview).toMatchObject({ saved: false, poolCents: 5000 });
    expect(Object.fromEntries(preview.creators.map((x: { handle: string; amountCents: number; sparks: number }) => [x.handle, [x.amountCents, x.sparks]]))).toEqual({ spacea: [3271, 4], spaceb: [1729, 2] });
    expect(await ctx.prisma.revenueLedger.count()).toBe(0);

    await admin.post('/api/admin/billing/community-pool').set('Origin', WEB).send({ month: label, usdCents: 10_000, source: 'adsense' }).expect(200);
    const bal = await ctx.prisma.creatorBalance.findUniqueOrThrow({ where: { channelId: a.channelId } });
    expect(bal.confirmedBalanceCents).toBe(3271n);
    const entry = await ctx.prisma.revenueLedger.findFirstOrThrow({ where: { channelId: b.channelId } });
    expect(entry).toMatchObject({ sourceType: 'COMMUNITY_POOL', creatorShareCents: 1729n });
    expect(entry.description).toBe(`Community pool for ${label} (10 hours watched, 2 Sparks, 300 views)`);
    expect((await b.agent.get('/api/hub/monetisation').expect(200)).body.earnings[0]).toMatchObject({ kind: 'COMMUNITY_POOL', amountCents: 1729 });

    expect((await admin.post('/api/admin/billing/community-pool').set('Origin', WEB).send({ month: label, usdCents: 10_000, source: 'adsense' }).expect(400)).body.message).toBe(`The adsense money of ${label} was already shared.`);
    const thisMonth = monthOf().toISOString().slice(0, 7);
    await admin.post('/api/admin/billing/community-pool').set('Origin', WEB).send({ month: thisMonth, usdCents: 10_000, source: 'adsense' }).expect(400);
    await a.agent.post('/api/admin/billing/community-pool').set('Origin', WEB).send({ month: label, usdCents: 1, source: 'other' }).expect(403);
    expect((await b.agent.get('/api/hub/sparks').expect(200)).body.lastPool).toMatchObject({ month: label, amountCents: 1729 });
    const ov = (await admin.get('/api/admin/overview').expect(200)).body;
    expect(ov).toMatchObject({ creators: { spaces: 3, monetised: 2 }, money: { owedToCreatorsCents: 5000 } });
    expect(ov.people.users).toBeGreaterThanOrEqual(7);
    expect(ov.series).toHaveLength(30);
    await a.agent.get('/api/admin/overview').expect(403);
    expect((await admin.get('/api/admin/billing/community-pool').expect(200)).body.pools).toEqual([expect.objectContaining({ month: label, source: 'adsense', allocatedCents: 5000, channels: 2 })]);
  });
});
