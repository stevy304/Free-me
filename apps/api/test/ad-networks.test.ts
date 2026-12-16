import request from 'supertest';
import { makeApp, resetDb, signIn, WEB } from './helpers';
import { forgetAdNetworks } from '../src/settings/ad-networks';

// Administration → Ad networks: video and audio networks in order, ads.txt and app-ads.txt, and ads started per network.
const GOOGLE = 'https://pubads.g.doubleclick.net/gampad/ads?iu=/1234/getplay&output=vast';
const ADSTERRA = 'https://s.adsterra.example/vast.xml?key=abc';
const AUDIO = 'https://pubads.g.doubleclick.net/gampad/ads?iu=/1234/getplay-audio&ad_type=audio';
const DAY = 86_400_000;

let ctx: Awaited<ReturnType<typeof makeApp>>;
beforeAll(async () => { ctx = await makeApp({ adminEmails: ['admin@example.com'] }); });
beforeEach(async () => { forgetAdNetworks(); await resetDb(ctx.prisma); await ctx.prisma.appSetting.deleteMany({ where: { key: 'ads:networks' } }); ctx.mail.outbox.length = 0; await ctx.clearLimits(); });
afterAll(async () => { await ctx.app.close(); });

const nets = [
  { id: 'google-video', preset: 'google', name: 'Google Ad Manager (video)', format: 'video', url: GOOGLE, ecpmUsdCents: 50, enabled: true },
  { id: 'adsterra-video', preset: 'adsterra', name: 'Adsterra', format: 'video', url: ADSTERRA, ecpmUsdCents: 25, enabled: true },
  { id: 'google-audio', preset: 'google', name: 'Google Ad Manager (audio)', format: 'audio', url: AUDIO, ecpmUsdCents: 100, enabled: true },
  { id: 'off', preset: 'custom', name: 'Paused', format: 'video', url: 'https://ads.example/vast', ecpmUsdCents: 10, enabled: false },
];

test('an admin sets networks in order; videos get the enabled ones; starts are counted per network', async () => {
  const admin = await signIn(ctx.http, ctx.mail, 'admin@example.com');
  const viewer = await signIn(ctx.http, ctx.mail, 'viewer@example.com');
  await viewer.agent.put('/api/admin/ad-networks').set('Origin', WEB).send({ networks: nets }).expect(403);

  const saved = (await admin.agent.put('/api/admin/ad-networks').set('Origin', WEB).send({ networks: nets, adsTxt: 'google.com, pub-1234567890123456, DIRECT, f08c47fec0942fa0', appAdsTxt: ['# comment', 'adsterra.com, 12345, DIRECT'] }).expect(200)).body;
  expect(saved.networks.map((n: { id: string }) => n.id)).toEqual(['google-video', 'adsterra-video', 'google-audio', 'off']);
  expect(saved.presets.map((p: { id: string }) => p.id)).toContain('adswizz');

  const pub = (await request(ctx.http).get('/api/ads/web-config').expect(200)).body;
  expect(pub.adsTxt).toEqual(['google.com, pub-1234567890123456, DIRECT, f08c47fec0942fa0']);
  expect(pub.appAdsTxt).toEqual(['adsterra.com, 12345, DIRECT']);

  // A monetised creator's long video: every slot carries the enabled networks in order, video and audio.
  const c = await signIn(ctx.http, ctx.mail, 'maker@example.com');
  const ch = (await c.agent.post('/api/channels').set('Origin', WEB).send({ handle: 'maker', name: 'Maker' }).expect(201)).body.channel;
  await ctx.prisma.user.update({ where: { email: 'maker@example.com' }, data: { premiumUntil: new Date(Date.now() + 30 * DAY) } });
  await ctx.prisma.creatorEligibility.create({ data: { channelId: ch.id, isEligible: true, appliedForMonetization: true, approvedAt: new Date() } });
  const v = await ctx.prisma.video.create({ data: { channelId: ch.id, title: 'Podcast', isPodcast: true, durationSeconds: 600, status: 'READY', visibility: 'PUBLIC', mediaLocation: 'PUBLIC', publishedAt: new Date(), safetyCheckedAt: new Date(), hlsMasterKey: 'hls/p.m3u8' } });
  const slots = (await request(ctx.http).get(`/api/videos/${v.id}/ads`).expect(200)).body.slots;
  expect(slots[0]).toEqual({ at: 0, podcast: true, networks: [
    { id: 'google-video', format: 'video', url: GOOGLE }, { id: 'adsterra-video', format: 'video', url: ADSTERRA }, { id: 'google-audio', format: 'audio', url: AUDIO },
  ] });

  await request(ctx.http).post('/api/ads/network-started').set('Origin', WEB).send({ network: 'google-audio' }).expect(204);
  await request(ctx.http).post('/api/ads/network-started').set('Origin', WEB).send({ network: 'google-audio' }).expect(204);
  await request(ctx.http).post('/api/ads/network-started').set('Origin', WEB).send({ network: 'nobody' }).expect(400);
  const after = (await admin.agent.get('/api/admin/ad-networks').expect(200)).body.networks;
  const audio = after.find((n: { id: string }) => n.id === 'google-audio');
  expect(audio.started).toBe(2);
  expect(audio.estimatedUsdCents).toBe(0); // 2 ads at $1 per 1,000 rounds to 0 cents
  expect(audio.daily.at(-1)).toBe(2);
});

test('bad settings are refused in plain words', async () => {
  const admin = await signIn(ctx.http, ctx.mail, 'admin@example.com');
  const put = (body: object) => admin.agent.put('/api/admin/ad-networks').set('Origin', WEB).send(body);
  expect((await put({ networks: [{ ...nets[0], url: 'https://evil.example/vast' }] }).expect(400)).body.message).toMatch(/Google Ad Manager/);
  expect((await put({ networks: [{ ...nets[1], url: 'http://s.adsterra.example/vast' }] }).expect(400)).body.message).toMatch(/https/);
  expect((await put({ networks: [{ ...nets[1], url: 'https://127.0.0.1/vast' }] }).expect(400)).body.message).toMatch(/public ad server/);
  expect((await put({ networks: [{ ...nets[1], format: 'audio' }] }).expect(400)).body.message).toMatch(/does not sell audio/);
  expect((await put({ networks: [nets[0], { ...nets[1], id: 'google-video' }] }).expect(400)).body.message).toMatch(/repeated id/);
  expect((await put({ adsTxt: 'not a line' }).expect(400)).body.message).toMatch(/ads\.txt line/);
});
