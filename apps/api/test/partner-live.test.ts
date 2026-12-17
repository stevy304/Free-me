import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { makeApp, resetDb, signIn, WEB } from './helpers';
import { browserLadder, browserLiveArgs, browserLiveMaster } from '../src/live/browser-hls';

// Partner Spaces (@agasobanuyekacu): no upload limits; and live shows in 1080p or as audio podcasts.
const dir = mkdtempSync(join(tmpdir(), 'freeme-partner-'));
let ctx: Awaited<ReturnType<typeof makeApp>>;
beforeAll(async () => { ctx = await makeApp({ redis: false, storageDir: join(dir, 'storage'), env: { STORAGE_QUOTA_GB: '1', STORAGE_QUOTA_PREMIUM_GB: '3' } }); });
beforeEach(async () => { await resetDb(ctx.prisma); ctx.mail.outbox.length = 0; await ctx.clearLimits(); });
afterAll(async () => { await ctx.app.close(); rmSync(dir, { recursive: true, force: true }); });

const upload = (agent: any, sizeBytes: number) => agent.post('/api/uploads').set('Origin', WEB).send({ fileName: 'episode.mp4', sizeBytes });

test('the partner handle is kept for the partner; a partner Space uploads with no limits', async () => {
  const other = await signIn(ctx.http, ctx.mail, 'someone@example.com');
  const refused = await other.agent.post('/api/channels').set('Origin', WEB).send({ handle: 'Agasobanuyekacu', name: 'Agasobanuye Kacu' }).expect(400);
  expect(refused.body.message).toMatch(/partner/);
  expect((await request(ctx.http).get('/api/channels/handle-available?handle=agasobanuyekacu').expect(200)).body.available).toBe(false);

  const p = await signIn(ctx.http, ctx.mail, 'partner@example.com');
  await ctx.prisma.user.update({ where: { email: 'partner@example.com' }, data: { roles: { set: ['VIEWER', 'CREATOR', 'PARTNER'] } } });
  await ctx.clearLimits();
  await p.agent.post('/api/channels').set('Origin', WEB).send({ handle: '@Agasobanuyekacu', name: 'Agasobanuye Kacu' }).expect(201);
  const channel = await ctx.prisma.channel.findUniqueOrThrow({ where: { handle: 'agasobanuyekacu' } });
  expect(channel.isVerified).toBe(true);

  // The 10 free uploads of the month are used: a partner still uploads.
  await ctx.prisma.channel.update({ where: { id: channel.id }, data: { recentUploads: Array.from({ length: 10 }, () => new Date()) } });
  // Bigger than the 20 GB everyone else can send, and bigger than the 1 GB a Space keeps: no limit.
  const big = await upload(p.agent, 200 * 1024 ** 3).expect(201);
  expect(big.body.partCount).toBeLessThanOrEqual(10_000);
  await upload(p.agent, 3e9).expect(201);
  expect((await p.agent.get('/api/hub/videos/storage').expect(200)).body.quotaBytes).toBeNull();

  // Anyone else: the usual limits.
  await other.agent.post('/api/channels').set('Origin', WEB).send({ handle: 'someone', name: 'Someone' }).expect(201);
  await ctx.prisma.user.update({ where: { email: 'someone@example.com' }, data: { roles: { set: ['VIEWER', 'CREATOR'] } } });
  await ctx.clearLimits();
  await upload(other.agent, 200 * 1024 ** 3).expect(400);
});

test('a live show can be an audio podcast or 1080p, chosen before going live', async () => {
  const host = await signIn(ctx.http, ctx.mail, 'podcaster@example.com');
  await ctx.prisma.user.update({ where: { email: 'podcaster@example.com' }, data: { roles: { set: ['VIEWER', 'CREATOR', 'PARTNER'] } } });
  await ctx.clearLimits();
  await host.agent.post('/api/channels').set('Origin', WEB).send({ handle: 'agasobanuyekacu', name: 'Agasobanuye Kacu' }).expect(201);
  const stream = (await host.agent.get('/api/hub/live').expect(200)).body.stream;
  expect(stream).toMatchObject({ format: 'video', quality: 720, audioUrl: null });
  await host.agent.patch('/api/hub/live').set('Origin', WEB).send({ quality: 4320 }).expect(400);
  await host.agent.patch('/api/hub/live').set('Origin', WEB).send({ format: 'radio' }).expect(400);
  expect((await host.agent.patch('/api/hub/live').set('Origin', WEB).send({ format: 'podcast' }).expect(200)).body.stream.format).toBe('podcast');
  expect((await host.agent.patch('/api/hub/live').set('Origin', WEB).send({ format: 'video', quality: 1080 }).expect(200)).body.stream).toMatchObject({ format: 'video', quality: 1080 });
  const viewer = (await request(ctx.http).get(`/api/live/${stream.id}`).expect(200)).body;
  expect(viewer.stream.channel).toMatchObject({ handle: 'agasobanuyekacu', followerCount: 0 });
  expect(viewer.viewer).toEqual({ following: false, isOwner: false });

  // Once live, the encoder is running with them: they cannot change.
  await ctx.prisma.liveStream.update({ where: { id: stream.id }, data: { status: 'LIVE', source: 'browser', startedAt: new Date(), format: 'podcast' } });
  await host.agent.patch('/api/hub/live').set('Origin', WEB).send({ quality: 720 }).expect(400);
  const live = (await request(ctx.http).get(`/api/live/${stream.id}`).expect(200)).body.stream;
  expect(live.format).toBe('podcast');
  expect(live.audioUrl).toMatch(new RegExp(`/live/${stream.id}/audio\\.m3u8$`));
  expect((await request(ctx.http).get('/api/live').expect(200)).body.streams[0]).toMatchObject({ id: stream.id, format: 'podcast' });
});

test('the browser encoder makes 360p to 1080p for a 1080p show, and a light picture plus sound alone for a podcast', () => {
  const outputs = (args: string[]) => args.filter((a) => a.endsWith('.m3u8')).map((a) => a.split('/').pop());
  expect(outputs(browserLiveArgs('/tmp/x'))).toEqual(['360p.m3u8', '720p.m3u8']);
  expect(outputs(browserLiveArgs('/tmp/x', 2, 'video', 1080))).toEqual(['360p.m3u8', '720p.m3u8', '1080p.m3u8']);
  const podcast = browserLiveArgs('/tmp/x', 2, 'podcast');
  expect(outputs(podcast)).toEqual(['720p.m3u8', 'audio.m3u8']);
  expect(podcast.join(' ')).toContain('[0:v]fps=15,null[v0]');
  expect(podcast.join(' ')).toContain('-b:a 128k');
  const master = browserLiveMaster(browserLadder('video', 1080));
  expect(master).toContain('RESOLUTION=1920x1080');
  expect(browserLiveMaster(browserLadder('podcast'), 15)).not.toContain('audio.m3u8');
});
