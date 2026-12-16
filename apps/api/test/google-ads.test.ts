import request from 'supertest';
import { makeApp, resetDb, signIn, WEB } from './helpers';
import { loadConfig } from '../src/config/config';
import { forgetAdNetworks } from '../src/settings/ad-networks';

// Slots that no business campaign fills go to Google's ad tag (played in our own player with Google's IMA SDK).
const TAG = 'https://pubads.g.doubleclick.net/gampad/ads?iu=/1234/freeme&sz=640x480&ciu_szs=300x250&gdfp_req=1&output=vast&unviewed_position_start=1';
let ctx: Awaited<ReturnType<typeof makeApp>>;
beforeAll(async () => { ctx = await makeApp({ env: { GOOGLE_VAST_TAG_URL: TAG } }); });
beforeEach(async () => { forgetAdNetworks(); await resetDb(ctx.prisma); ctx.mail.outbox.length = 0; await ctx.clearLimits(); });
afterAll(async () => { await ctx.app.close(); });

const DAY = 86_400_000;
async function monetisedVideo(data: object = {}) {
  const c = await signIn(ctx.http, ctx.mail, 'maker@example.com');
  const ch = (await c.agent.post('/api/channels').set('Origin', WEB).send({ handle: 'maker', name: 'Maker' }).expect(201)).body.channel;
  await ctx.prisma.user.update({ where: { email: 'maker@example.com' }, data: { premiumUntil: new Date(Date.now() + 30 * DAY) } });
  await ctx.prisma.creatorEligibility.create({ data: { channelId: ch.id, isEligible: true, appliedForMonetization: true, approvedAt: new Date() } });
  return ctx.prisma.video.create({ data: { channelId: ch.id, title: 'Two hour lesson', durationSeconds: 7200, status: 'READY', visibility: 'PUBLIC', mediaLocation: 'PUBLIC', publishedAt: new Date(), safetyCheckedAt: new Date(), hlsMasterKey: 'hls/master.m3u8', ...data } });
}

describe('Google video ads', () => {
  test('with no campaign, a long video gets Google before it and halfway through; the tag is ours, not the viewer\'s', async () => {
    const v = await monetisedVideo();
    const slots = (await request(ctx.http).get(`/api/videos/${v.id}/ads`).expect(200)).body.slots;
    const google = [{ id: 'google', format: 'video', url: TAG }];
    expect(slots).toEqual([{ at: 0, networks: google, podcast: false }, { at: 3600, networks: google, podcast: false }]);
  });

  test('never on videos made for children, for Plus members, or for creators who are not monetised', async () => {
    const kids = await monetisedVideo({ madeForKids: true });
    expect((await request(ctx.http).get(`/api/videos/${kids.id}/ads`).expect(200)).body.slots).toEqual([]);

    const v = await ctx.prisma.video.create({ data: { channelId: kids.channelId, title: 'Normal', durationSeconds: 600, status: 'READY', visibility: 'PUBLIC', mediaLocation: 'PUBLIC', publishedAt: new Date(), safetyCheckedAt: new Date(), hlsMasterKey: 'hls/m2.m3u8' } });
    const viewer = await signIn(ctx.http, ctx.mail, 'plus@example.com');
    expect((await viewer.agent.get(`/api/videos/${v.id}/ads`).expect(200)).body.slots).toHaveLength(2);
    await ctx.prisma.user.update({ where: { email: 'plus@example.com' }, data: { plusUntil: new Date(Date.now() + 30 * DAY) } });
    expect((await viewer.agent.get(`/api/videos/${v.id}/ads`).expect(200)).body.slots).toEqual([]);

    await ctx.prisma.creatorEligibility.updateMany({ data: { isEligible: false } });
    expect((await request(ctx.http).get(`/api/videos/${v.id}/ads`).expect(200)).body.slots).toEqual([]);
  });

  test('without a tag, no Google slots', async () => {
    const off = await makeApp({});
    try {
      await resetDb(off.prisma);
      const c = await signIn(off.http, off.mail, 'maker@example.com');
      const ch = (await c.agent.post('/api/channels').set('Origin', WEB).send({ handle: 'maker', name: 'Maker' }).expect(201)).body.channel;
      await off.prisma.user.update({ where: { email: 'maker@example.com' }, data: { premiumUntil: new Date(Date.now() + 30 * DAY) } });
      await off.prisma.creatorEligibility.create({ data: { channelId: ch.id, isEligible: true, appliedForMonetization: true, approvedAt: new Date() } });
      const v = await off.prisma.video.create({ data: { channelId: ch.id, title: 'x', durationSeconds: 600, status: 'READY', visibility: 'PUBLIC', mediaLocation: 'PUBLIC', publishedAt: new Date(), safetyCheckedAt: new Date(), hlsMasterKey: 'hls/m.m3u8' } });
      expect((await request(off.http).get(`/api/videos/${v.id}/ads`).expect(200)).body.slots).toEqual([]);
    } finally { await off.app.close(); }
  });
});

describe('GOOGLE_VAST_TAG_URL', () => {
  const base = { NODE_ENV: 'test', DATABASE_URL: 'postgresql://x', APP_URL: WEB, STORAGE_DRIVER: 'local', SESSION_SECRET: 'test-session-secret-0123456789-abcdefghijklmnop' };
  test('only Google\'s ad servers over https are accepted', () => {
    expect(() => loadConfig({ ...base, GOOGLE_VAST_TAG_URL: TAG })).not.toThrow();
    expect(() => loadConfig({ ...base, GOOGLE_VAST_TAG_URL: 'https://evil.example/vast.xml' })).toThrow(/GOOGLE_VAST_TAG_URL/);
    expect(() => loadConfig({ ...base, GOOGLE_VAST_TAG_URL: TAG.replace('https', 'http') })).toThrow(/GOOGLE_VAST_TAG_URL/);
    expect(() => loadConfig({ ...base, GOOGLE_VAST_TAG_URL: 'not a url' })).toThrow(/GOOGLE_VAST_TAG_URL/);
    expect(loadConfig(base).googleAds.vastTagUrl).toBeNull();
  });
});
