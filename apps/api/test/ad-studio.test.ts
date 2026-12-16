import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { makeApp, resetDb, signIn, WEB } from './helpers';
import { Billing } from '../src/billing/billing';

// Ad Studio: ad videos are a Premium upload, kept apart from the Space's videos and out of every public list.
const dir = mkdtempSync(join(tmpdir(), 'freeme-adstudio-'));
let ctx: Awaited<ReturnType<typeof makeApp>>;
beforeAll(async () => { ctx = await makeApp({ redis: false, storageDir: join(dir, 'storage'), adminEmails: ['admin@example.com'] }); }, 60_000);
beforeEach(async () => { await resetDb(ctx.prisma); ctx.mail.outbox.length = 0; await ctx.clearLimits(); });
afterAll(async () => { await ctx.app.close(); rmSync(dir, { recursive: true, force: true }); });

test('any Space can upload an ad video; it starts unlisted, lives only in Ad Studio and can never be made public', async () => {
  const shop = await signIn(ctx.http, ctx.mail, 'shop@example.com');
  await shop.agent.post('/api/channels').set('Origin', WEB).send({ handle: 'shop', name: 'Shop' }).expect(201);

  // Advertising is open to every account with a Space (no Premium needed): the funds pay for the views.

  const ad = (await shop.agent.post('/api/uploads').set('Origin', WEB).send({ fileName: 'Summer sale.mp4', sizeBytes: 1000, ad: true }).expect(201)).body;
  const normal = (await shop.agent.post('/api/uploads').set('Origin', WEB).send({ fileName: 'vlog.mp4', sizeBytes: 1000 }).expect(201)).body;
  expect(await ctx.prisma.video.findUnique({ where: { id: ad.videoId }, select: { isAd: true, visibility: true } })).toEqual({ isAd: true, visibility: 'UNLISTED' });

  const space = (await shop.agent.get('/api/hub/videos').expect(200)).body.videos.map((v: { id: string }) => v.id);
  const ads = (await shop.agent.get('/api/hub/videos?ads=true').expect(200)).body.videos;
  expect(space).toEqual([normal.videoId]);
  expect(ads.map((v: { id: string; isAd: boolean }) => [v.id, v.isAd])).toEqual([[ad.videoId, true]]);

  await shop.agent.patch(`/api/hub/videos/${ad.videoId}`).set('Origin', WEB).send({ visibility: 'PUBLIC' }).expect(400);
  await shop.agent.patch(`/api/hub/videos/${ad.videoId}`).set('Origin', WEB).send({ title: 'Summer sale, 20% off' }).expect(200);

  // Even if it were marked public and ready, no public list shows an ad.
  await ctx.prisma.video.update({ where: { id: ad.videoId }, data: { visibility: 'PUBLIC', status: 'READY', publishedAt: new Date(), durationSeconds: 15 } });
  const feed = (await shop.agent.get('/api/videos').expect(200)).body;
  expect(JSON.stringify(feed)).not.toContain(ad.videoId);
});

test('before payments are switched on, an administrator approves an ad without payment: it plays, and counts no revenue', async () => {
  const shop = await signIn(ctx.http, ctx.mail, 'shop@example.com');
  const shopCh = (await shop.agent.post('/api/channels').set('Origin', WEB).send({ handle: 'shop', name: 'Shop' }).expect(201)).body.channel;
  await ctx.prisma.user.update({ where: { email: 'shop@example.com' }, data: { premiumUntil: new Date(Date.now() + 86_400_000) } });
  const ad = await ctx.prisma.video.create({ data: { channelId: shopCh.id, title: 'Summer sale', isAd: true, durationSeconds: 15, status: 'READY', visibility: 'UNLISTED', mediaLocation: 'PUBLIC', hlsMasterKey: 'hls/master.m3u8', publishedAt: new Date() } });
  const camp = (await shop.agent.post('/api/ads/campaigns').set('Origin', WEB).send({ businessName: 'Shop', country: 'RW', headline: 'Summer sale', destinationUrl: 'https://shop.example.com', videoId: ad.id, budgetUsdCents: 900, days: 3, targetCountries: [] }).expect(201)).body.campaign;
  expect(camp.status).toBe('DRAFT');

  // A creator in the monetisation programme, with a video.
  const maker = await signIn(ctx.http, ctx.mail, 'maker@example.com');
  const makerCh = (await maker.agent.post('/api/channels').set('Origin', WEB).send({ handle: 'maker', name: 'Maker' }).expect(201)).body.channel;
  await ctx.prisma.user.update({ where: { email: 'maker@example.com' }, data: { premiumUntil: new Date(Date.now() + 86_400_000) } });
  await maker.agent.post('/api/hub/monetisation/join').set('Origin', WEB).expect(200);
  const v = await ctx.prisma.video.create({ data: { channelId: makerCh.id, title: 'Hills', durationSeconds: 120, status: 'READY', visibility: 'PUBLIC', mediaLocation: 'PUBLIC', hlsMasterKey: 'hls/master.m3u8', publishedAt: new Date() } });
  expect((await maker.agent.get(`/api/videos/${v.id}/ads`).expect(200)).body.slots).toEqual([]); // not approved yet

  const admin = (await signIn(ctx.http, ctx.mail, 'admin@example.com')).agent;
  await shop.agent.post(`/api/admin/billing/campaigns/${camp.id}/review`).set('Origin', WEB).send({ approve: true, free: true }).expect(403);
  await admin.post(`/api/admin/billing/campaigns/${camp.id}/review`).set('Origin', WEB).send({ approve: true }).expect(400); // unpaid: only "without payment"
  expect((await admin.get('/api/admin/billing/campaigns?status=DRAFT').expect(200)).body.campaigns.map((c: any) => c.id)).toEqual([camp.id]);
  await admin.post(`/api/admin/billing/campaigns/${camp.id}/review`).set('Origin', WEB).send({ approve: true, free: true }).expect(200);
  const row = await ctx.prisma.campaign.findUniqueOrThrow({ where: { id: camp.id } });
  expect(row).toMatchObject({ status: 'ACTIVE', dailyRateCents: 0, days: 3, reviewNote: 'Approved without payment by Getplay' });

  // A viewer without a plan sees it; the Premium creator (Premium includes Plus: no ads) does not.
  const slots = (await request(ctx.http).get(`/api/videos/${v.id}/ads`).expect(200)).body.slots;
  expect(slots).toEqual([expect.objectContaining({ at: 0, ad: expect.objectContaining({ campaignId: camp.id, headline: 'Summer sale' }) })]);
  // The ad shows who is advertising (their Space's picture and handle) and the button they chose.
  expect(slots[0].ad).toMatchObject({ action: 'WEBSITE', destinationUrl: 'https://shop.example.com', advertiser: { name: 'Shop', handle: 'shop', avatarUrl: null, verified: false } });
  // "Send message" needs no website; "Visit website" does.
  const base = { businessName: 'Shop', country: 'RW', headline: 'Talk to us', videoId: ad.id, budgetUsdCents: 900, days: 3, targetCountries: [] };
  await shop.agent.post('/api/ads/campaigns').set('Origin', WEB).send({ ...base, action: 'WEBSITE' }).expect(400);
  await shop.agent.post('/api/ads/campaigns').set('Origin', WEB).send({ ...base, action: 'SHOUT' }).expect(400);
  const talk = (await shop.agent.post('/api/ads/campaigns').set('Origin', WEB).send({ ...base, action: 'MESSAGE' }).expect(201)).body.campaign;
  expect(talk).toMatchObject({ action: 'MESSAGE', destinationUrl: '' });
  await ctx.prisma.campaign.delete({ where: { id: talk.id } });
  expect((await maker.agent.get(`/api/videos/${v.id}/ads`).expect(200)).body.slots).toEqual([]);
  await admin.post(`/api/admin/billing/campaigns/${camp.id}/review`).set('Origin', WEB).send({ approve: true, free: true }).expect(400); // already running

  // A campaign that names no creators plays before every video, also those of creators outside the programme
  // (they are not paid for it), with a skip after 10 seconds.
  const other = await signIn(ctx.http, ctx.mail, 'other@example.com');
  const otherCh = (await other.agent.post('/api/channels').set('Origin', WEB).send({ handle: 'other', name: 'Other' }).expect(201)).body.channel;
  const plain = await ctx.prisma.video.create({ data: { channelId: otherCh.id, title: 'Market day', durationSeconds: 90, status: 'READY', visibility: 'PUBLIC', mediaLocation: 'PUBLIC', hlsMasterKey: 'hls/master.m3u8', publishedAt: new Date() } });
  expect((await request(ctx.http).get(`/api/videos/${plain.id}/ads`).expect(200)).body).toMatchObject({ banner: false, slots: [{ at: 0, ad: expect.objectContaining({ campaignId: camp.id, skipAfterSeconds: 10 }) }] });
  expect((await request(ctx.http).post('/api/ads/impressions').set('Origin', WEB).send({ campaignId: camp.id, videoId: plain.id }).expect(201)).body.impressionId).toBeTruthy();

  // Administrators see ads too (to check the ones they approve): their role is not an ad-free plan.
  expect((await admin.get(`/api/videos/${plain.id}/ads`).expect(200)).body.slots).toHaveLength(1);

  // Aimed at Rwanda: shown in Rwanda and to viewers whose country is unknown, never in another known country.
  await ctx.prisma.campaign.update({ where: { id: camp.id }, data: { targetCountries: ['RW'] } });
  expect((await request(ctx.http).get(`/api/videos/${plain.id}/ads`).expect(200)).body.slots).toHaveLength(1);
  expect((await request(ctx.http).get(`/api/videos/${plain.id}/ads`).set('cf-ipcountry', 'RW').expect(200)).body.slots).toHaveLength(1);
  expect((await request(ctx.http).get(`/api/videos/${plain.id}/ads`).set('cf-ipcountry', 'KE').expect(200)).body.slots).toEqual([]);
  expect((await request(ctx.http).post('/api/ads/impressions').set('Origin', WEB).set('cf-ipcountry', 'KE').send({ campaignId: camp.id, videoId: plain.id }).expect(201)).body.impressionId).toBeNull();
  await ctx.prisma.campaign.update({ where: { id: camp.id }, data: { targetCountries: [] } });

  // The day it ran is settled with $0: creators are not paid for money that never came in.
  await ctx.prisma.campaign.update({ where: { id: camp.id }, data: { startDate: new Date(Date.now() - 2 * 86_400_000) } });
  await new Billing(ctx.prisma as never, ctx.config).settleAds();
  const days = await ctx.prisma.adDaySettlement.findMany();
  expect(days.length).toBeGreaterThan(0);
  expect(days.every((d) => d.grossCents === 0n && d.creatorPoolCents === 0n)).toBe(true);
});


test('ad credit from Getplay pays for ads for real: one payment per draft, never more than the balance, kept apart from income', async () => {
  const official = await signIn(ctx.http, ctx.mail, 'official@example.com');
  const ch = (await official.agent.post('/api/channels').set('Origin', WEB).send({ handle: 'getplayhq', name: 'Getplay' }).expect(201)).body.channel;
  const ad = await ctx.prisma.video.create({ data: { channelId: ch.id, title: 'Welcome', isAd: true, durationSeconds: 15, status: 'READY', visibility: 'UNLISTED', mediaLocation: 'PUBLIC', hlsMasterKey: 'hls/master.m3u8', publishedAt: new Date() } });
  const admin = (await signIn(ctx.http, ctx.mail, 'admin@example.com')).agent;

  // Only administrators give credit; by Space handle (or email).
  await official.agent.post('/api/admin/billing/ad-credit').set('Origin', WEB).send({ handle: 'getplayhq', usdCents: 10_000 }).expect(403);
  const granted = (await admin.post('/api/admin/billing/ad-credit').set('Origin', WEB).send({ handle: '@getplayhq', usdCents: 10_000, note: 'Launch ads' }).expect(200)).body;
  expect(granted).toMatchObject({ handle: 'getplayhq', creditCents: 10_000 });
  expect(await ctx.prisma.auditLog.count({ where: { action: 'AD_CREDIT_GRANTED' } })).toBe(1);

  const create = (cents: number) => official.agent.post('/api/ads/campaigns').set('Origin', WEB).send({ businessName: 'Getplay', country: 'RW', headline: 'Welcome to Getplay', destinationUrl: 'https://getplay.example.com', videoId: ad.id, budgetUsdCents: cents, days: 5, targetCountries: [] }).expect(201);
  const camp = (await create(6_000)).body.campaign;
  expect((await official.agent.get('/api/ads/campaigns').expect(200)).body.business.creditCents).toBe(10_000);

  // Paying with credit is immediate: the ad goes to review and the balance goes down; a second tap pays nothing.
  const paid = (await official.agent.post(`/api/ads/campaigns/${camp.id}/pay`).set('Origin', WEB).send({ method: 'credit' }).expect(201)).body.payment;
  expect(paid).toMatchObject({ method: 'credit', status: 'SUCCEEDED', usdCents: 6_000, campaignId: camp.id });
  await official.agent.post(`/api/ads/campaigns/${camp.id}/pay`).set('Origin', WEB).send({ method: 'credit' }).expect(400);
  expect((await ctx.prisma.campaign.findUniqueOrThrow({ where: { id: camp.id } })).status).toBe('PENDING_REVIEW');
  expect((await ctx.prisma.advertiser.findFirstOrThrow()).creditBalanceCents).toBe(4_000n);

  // Never more than the balance, even with two payments at once.
  const big = (await create(5_000)).body.campaign;
  await official.agent.post(`/api/ads/campaigns/${big.id}/pay`).set('Origin', WEB).send({ method: 'credit' }).expect(400);
  const [a, b] = [(await create(3_000)).body.campaign, (await create(3_000)).body.campaign];
  const both = await Promise.all([a, b].map((c) => official.agent.post(`/api/ads/campaigns/${c.id}/pay`).set('Origin', WEB).send({ method: 'credit' })));
  expect(both.map((r) => r.status).sort()).toEqual([201, 400]);
  expect((await ctx.prisma.advertiser.findFirstOrThrow()).creditBalanceCents).toBe(1_000n);

  // Reviewed like any paid ad: it runs at its full daily rate (real money, shared with creators), and can take more funds.
  await admin.post(`/api/admin/billing/campaigns/${camp.id}/review`).set('Origin', WEB).send({ approve: true }).expect(200);
  expect(await ctx.prisma.campaign.findUniqueOrThrow({ where: { id: camp.id } })).toMatchObject({ status: 'ACTIVE', dailyRateCents: 1_200 });
  await official.agent.post(`/api/ads/campaigns/${camp.id}/funds`).set('Origin', WEB).send({ method: 'credit', usdCents: 1_000 }).expect(200);
  expect((await ctx.prisma.campaign.findUniqueOrThrow({ where: { id: camp.id } })).budgetAmountCents).toBe(7_000n);
  expect((await ctx.prisma.advertiser.findFirstOrThrow()).creditBalanceCents).toBe(0n);

  // Administration shows it as Getplay's own spending, not as income.
  const money = (await admin.get('/api/admin/billing').expect(200)).body;
  expect(money.last30Days).toMatchObject({ adsUsdCents: 0, adCreditSpentUsdCents: 10_000 });
  expect(money.adCreditUnspentUsdCents).toBe(0);
  // Credit can be taken back, never below zero.
  await admin.post('/api/admin/billing/ad-credit').set('Origin', WEB).send({ email: 'official@example.com', usdCents: -100 }).expect(400);
});

test('a $2 starter campaign works; measured costs protect new commitments without changing existing campaign rates', async () => {
  const originalCosts = ctx.config.billing.adEconomics;
  try {
    const admin = (await signIn(ctx.http, ctx.mail, 'admin@example.com')).agent;
    const shop = (await signIn(ctx.http, ctx.mail, 'starter@example.com')).agent;
    const ch = (await shop.post('/api/channels').set('Origin', WEB).send({ handle: 'starter', name: 'Starter shop' }).expect(201)).body.channel;
    const clip = await ctx.prisma.video.create({ data: { channelId: ch.id, title: 'Starter ad', isAd: true, durationSeconds: 15, status: 'READY', visibility: 'UNLISTED', mediaLocation: 'PUBLIC', hlsMasterKey: 'hls/master.m3u8' } });
    const form = { businessName: 'Starter Shop', country: 'RW', headline: 'Local sale', destinationUrl: 'https://shop.example.com', videoId: clip.id, budgetUsdCents: 200, days: 2 };
    await shop.post('/api/ads/campaigns').set('Origin', WEB).send({ ...form, budgetUsdCents: 68 }).expect(400);
    const old = (await shop.post('/api/ads/campaigns').set('Origin', WEB).send(form).expect(201)).body.campaign;
    expect(old).toMatchObject({ totalCents: 200, cpmCents: 100, viewsBought: 2000 });
    expect((await admin.get('/api/admin/billing/settings').expect(200)).body.adEconomics.status).toBe('UNVERIFIED_COSTS');
    ctx.config.billing.adEconomics = { costPer1000UsdCents: 50, paymentFeeBps: 600, targetMarginBps: 1000 };
    // A saved low price must not bypass the floor.
    const settings = (await admin.put('/api/admin/billing/settings').set('Origin', WEB).send({ prices: { adCpmUsdCents: 25 } }).expect(200)).body;
    expect(settings.prices.adCpmUsdCents).toBe(358);
    expect(settings.adEconomics).toMatchObject({ status: 'MODELLED', minimumCpmUsdCents: 358 });
    const plans = (await shop.get('/api/billing/plans').expect(200)).body;
    expect(plans.ads).toMatchObject({ usdCentsPer1000Views: 358, minBudgetUsdCents: 69, creatorShareBps: 7000, momentsCreatorShareBps: 6000, billingUnit: 'IMPRESSION' });
    const fresh = (await shop.post('/api/ads/campaigns').set('Origin', WEB).send(form).expect(201)).body.campaign;
    expect(fresh).toMatchObject({ cpmCents: 358, totalCents: 200, viewsBought: 558 });
    const refused = await shop.post(`/api/ads/campaigns/${old.id}/pay`).set('Origin', WEB).send({ method: 'manual' }).expect(400);
    expect(refused.body.message).toMatch(/Prices have changed/);
    await ctx.prisma.campaign.update({ where: { id: old.id }, data: { status: 'ACTIVE', reviewedAt: new Date() } });
    const topup = await shop.post(`/api/ads/campaigns/${old.id}/funds`).set('Origin', WEB).send({ method: 'manual', usdCents: 200 }).expect(400);
    expect(topup.body.message).toMatch(/older rate/);
    expect((await ctx.prisma.campaign.findUniqueOrThrow({ where: { id: old.id } })).cpmRateCents).toBe(100);
    await shop.get('/api/admin/billing/settings').expect(403);
  } finally { ctx.config.billing.adEconomics = originalCosts; }
});

test('individuals buy packs (RWF 1,000 to 30,000, cheaper per view as they grow); the first is doubled; Call and WhatsApp buttons; city and topic targeting', async () => {
  const shop = await signIn(ctx.http, ctx.mail, 'mama@example.com');
  const shopCh = (await shop.agent.post('/api/channels').set('Origin', WEB).send({ handle: 'mama', name: 'Mama Shop' }).expect(201)).body.channel;
  const ad = await ctx.prisma.video.create({ data: { channelId: shopCh.id, title: 'Chapati', isAd: true, durationSeconds: 15, status: 'READY', visibility: 'UNLISTED', mediaLocation: 'PUBLIC', hlsMasterKey: 'hls/master.m3u8', publishedAt: new Date() } });
  const first = (await shop.agent.get('/api/ads/campaigns').expect(200)).body;
  expect(first.launchOffer).toBe(true);
  expect(first.packs.map((p: any) => [p.id, p.rwf, p.views])).toEqual([['p1', 1000, 1000], ['p3', 3000, 3500], ['p10', 10000, 13000], ['p30', 30000, 45000]]);
  expect(first.packs[0].launchViews).toBe(2000);

  const base = { businessName: 'Mama Shop', country: 'RW', headline: 'Hot chapati', destinationUrl: 'https://mama.example.com', videoId: ad.id, days: 7 };
  const create = (extra: object) => shop.agent.post('/api/ads/campaigns').set('Origin', WEB).send({ ...base, ...extra });
  await create({}).expect(400); // a pack or an amount
  await create({ pack: 'p2' }).expect(400);
  // The first pack has twice the views; at least the views promised are delivered.
  const doubled = (await create({ pack: 'p1' }).expect(201)).body.campaign;
  expect(doubled).toMatchObject({ pack: 'p1', launchOffer: true, totalCents: 69 });
  expect(doubled.viewsBought).toBeGreaterThanOrEqual(2000);
  expect(doubled.viewsBought).toBeLessThan(2100);
  const three = (await create({ pack: 'p3' }).expect(201)).body.campaign;
  expect(three).toMatchObject({ pack: 'p3', launchOffer: false, totalCents: 207 });
  expect(three.viewsBought).toBeGreaterThanOrEqual(3500);
  const big = (await create({ pack: 'p30' }).expect(201)).body.campaign;
  expect(big.cpmCents).toBeLessThan(three.cpmCents); // cheaper per view
  expect(big.viewsBought).toBeGreaterThanOrEqual(45000);

  // Paying another ad first ends the launch offer: the doubled draft cannot be paid any more.
  await ctx.prisma.advertiser.update({ where: { userId: (await ctx.prisma.user.findUniqueOrThrow({ where: { email: 'mama@example.com' } })).id }, data: { creditBalanceCents: 1000n } });
  await shop.agent.post(`/api/ads/campaigns/${three.id}/pay`).set('Origin', WEB).send({ method: 'credit' }).expect(201);
  expect((await shop.agent.post(`/api/ads/campaigns/${doubled.id}/pay`).set('Origin', WEB).send({ method: 'credit' }).expect(400)).body.message).toContain('launch offer');
  expect((await shop.agent.get('/api/ads/campaigns').expect(200)).body.launchOffer).toBe(false);
  expect((await create({ pack: 'p1' }).expect(201)).body.campaign).toMatchObject({ launchOffer: false, viewsBought: 1000 });
  // A pack is bought whole.
  expect((await shop.agent.post(`/api/ads/campaigns/${three.id}/funds`).set('Origin', WEB).send({ method: 'credit', usdCents: 69 }).expect(400)).body.message).toContain('bought whole');
  // Businesses: any amount from about RWF 1,000.
  await create({ budgetUsdCents: 68 }).expect(400);
  await create({ budgetUsdCents: 69 }).expect(201);

  // Call and WhatsApp buttons need a number in international format.
  await create({ pack: 'p1', action: 'CALL' }).expect(400);
  await create({ pack: 'p1', action: 'WHATSAPP', phone: '0788123456' }).expect(400);
  expect((await create({ pack: 'p1', action: 'WHATSAPP', phone: '+250788123456' }).expect(201)).body.campaign).toMatchObject({ action: 'WHATSAPP', phone: '+250788123456', destinationUrl: '' });

  // Aimed at Musanze and at cooking videos: only viewers who live there, only before cooking videos.
  // Two of the seeded topics (other tests count them, so none are added here).
  const [cooking, music] = await ctx.prisma.category.findMany({ orderBy: { name: 'asc' }, take: 2 });
  await create({ pack: 'p1', targetCategoryIds: ['00000000-0000-4000-8000-000000000000'] }).expect(400);
  const aimed = (await create({ pack: 'p3', targetCities: [' Musanze '], targetCategoryIds: [cooking.id] }).expect(201)).body.campaign;
  expect(aimed).toMatchObject({ targetCities: ['musanze'], targetCategoryIds: [cooking.id] });
  await ctx.prisma.campaign.updateMany({ where: { id: { not: aimed.id } }, data: { status: 'PAUSED' } });
  await ctx.prisma.campaign.update({ where: { id: aimed.id }, data: { status: 'ACTIVE', reviewedAt: new Date(), startDate: new Date(Date.now() - 1000), endDate: new Date(Date.now() + 7 * 86_400_000) } });
  const owner = await signIn(ctx.http, ctx.mail, 'cook@example.com');
  const ownerCh = (await owner.agent.post('/api/channels').set('Origin', WEB).send({ handle: 'cook', name: 'Cook' }).expect(201)).body.channel;
  const video = (categoryId: string) => ctx.prisma.video.create({ data: { channelId: ownerCh.id, categoryId, title: 'Recipe', durationSeconds: 120, status: 'READY', visibility: 'PUBLIC', mediaLocation: 'PUBLIC', hlsMasterKey: 'hls/master.m3u8', publishedAt: new Date() } });
  const recipe = await video(cooking.id); const song = await video(music.id);
  const local = await signIn(ctx.http, ctx.mail, 'musanze@example.com');
  const localUser = await ctx.prisma.user.findUniqueOrThrow({ where: { email: 'musanze@example.com' } });
  await ctx.prisma.profile.upsert({ where: { userId: localUser.id }, update: { city: 'MUSANZE' }, create: { userId: localUser.id, displayName: 'Musanze viewer', city: 'MUSANZE' } });
  const slotsFor = async (agent: any, id: string) => (await agent.get(`/api/videos/${id}/ads`).expect(200)).body.slots.filter((s: any) => s.ad?.campaignId === aimed.id);
  expect(await slotsFor(local.agent, recipe.id)).toHaveLength(1);
  expect(await slotsFor(local.agent, song.id)).toHaveLength(0);
  expect(await slotsFor(request(ctx.http), recipe.id)).toHaveLength(0); // city unknown
  expect((await request(ctx.http).post('/api/ads/impressions').set('Origin', WEB).send({ campaignId: aimed.id, videoId: recipe.id }).expect(201)).body.impressionId).toBeNull();
  const shown = (await local.agent.post('/api/ads/impressions').set('Origin', WEB).send({ campaignId: aimed.id, videoId: recipe.id }).expect(201)).body.impressionId;
  // Live results: the watched view and the tap on its button.
  await local.agent.post(`/api/ads/impressions/${shown}/events`).set('Origin', WEB).send({ type: 'VIEW', ms: 5000 }).expect(200);
  await local.agent.post(`/api/ads/impressions/${shown}/events`).set('Origin', WEB).send({ type: 'CLICK', ms: 6000 }).expect(200);
  expect((await shop.agent.get('/api/ads/campaigns').expect(200)).body.campaigns.find((c: any) => c.id === aimed.id)).toMatchObject({ impressions: 1, clicks: 1 });
});
