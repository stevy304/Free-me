import { execFileSync } from 'node:child_process';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { makeApp, resetDb, signIn, WEB } from './helpers';
import { CaptionError, toWebVtt } from '../src/media/captions';
import { forgetSecrets, saveSecrets } from '../src/settings/secrets';

// Captions with the local storage driver, and automatic captions with a stand-in for whisper.cpp that behaves like
// it: writes <-of>.vtt and reports the language it detected. Jobs run inside the API (no Redis).
const dir = mkdtempSync(join(tmpdir(), 'freeme-captions-'));
const storageDir = join(dir, 'storage');
const fakeWhisper = join(dir, 'whisper-cli');
const model = join(dir, 'ggml-base.bin');
const argsLog = join(dir, 'whisper-args.txt');
let ctx: Awaited<ReturnType<typeof makeApp>>;
// A stand-in for Anthropic's Messages API (used only once a key is saved): translates subtitle lines as "EN:<line>",
// and as the moderator publishes videos and titles but rejects what is said.
let claude: Server;
let claudeCalls: Array<{ model: string; text: string }> = [];

beforeAll(async () => {
  writeFileSync(model, 'not a real model');
  writeFileSync(fakeWhisper, `#!/bin/bash
echo "$@" >> ${argsLog}
of=""; lang="auto"; tr=""
while [ $# -gt 0 ]; do case "$1" in -of) of="$2"; shift;; -l) lang="$2"; shift;; -tr) tr=1;; esac; shift; done
[ "$lang" = "auto" ] && lang="sw"
echo "whisper_full_with_state: auto-detected language: $lang (p = 0.93)" >&2
if [ -n "$tr" ]; then printf 'WEBVTT\\n\\n00:00:00.000 --> 00:00:02.000\\nGood morning\\n\\n00:00:02.000 --> 00:00:04.000\\nWelcome\\n' > "$of.vtt"; exit 0; fi
printf 'WEBVTT\\n\\n00:00:00.000 --> 00:00:02.000\\nHabari za asubuhi\\n\\n00:00:02.000 --> 00:00:04.000\\n<font color="red">Karibu</font>\\n' > "$of.vtt"
`);
  chmodSync(fakeWhisper, 0o755);
  claude = createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      const j = JSON.parse(body);
      const c = j.messages[0].content;
      const text = typeof c === 'string' ? c : (c as Array<{ type: string; text?: string }>).filter((b) => b.type === 'text').map((b) => b.text).join('\n');
      claudeCalls.push({ model: j.model, text });
      let answer: unknown;
      const lines = /<lines>\n([\s\S]*)\n<\/lines>/.exec(text);
      if (lines) answer = { lines: (JSON.parse(lines[1]) as string[]).map((l) => `EN:${l}`) };
      else if (text.startsWith('What is said')) answer = { decision: 'reject', category: 'harassment', confidence: 0.95, reason: 'What is said threatens a person.' };
      else answer = { decision: 'publish', category: 'none', confidence: 0.95, reason: 'Fine.' };
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ id: 'msg_test', type: 'message', role: 'assistant', model: j.model, stop_sequence: null, stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 10 }, content: [{ type: 'text', text: JSON.stringify(answer) }] }));
    });
  });
  await new Promise<void>((r) => claude.listen(0, '127.0.0.1', r));
  ctx = await makeApp({ redis: false, storageDir, env: { WHISPER_CPP_PATH: fakeWhisper, WHISPER_MODEL: model, WHISPER_THREADS: '2', SAFETY_ANTHROPIC_URL: `http://127.0.0.1:${(claude.address() as AddressInfo).port}` } });
}, 60_000);
beforeEach(async () => { await resetDb(ctx.prisma); forgetSecrets(); claudeCalls = []; ctx.mail.outbox.length = 0; await ctx.clearLimits(); });
afterAll(async () => { await ctx.app.close(); claude.close(); rmSync(dir, { recursive: true, force: true }); });

test('SRT and WebVTT become clean WebVTT: times normalised, markup and notes dropped, bad cues skipped', () => {
  const srt = '﻿1\r\n00:00:01,500 --> 00:00:03,000\r\nHello <i>world</i>\r\n<script>alert(1)</script>there\r\n\r\n2\r\n00:00:05,000 --> 00:00:04,000\r\nBackwards\r\n\r\n3\r\n1:02:03,4 --> 1:02:05,000\r\nLate line\r\n';
  const { vtt, cues } = toWebVtt(srt);
  expect(cues).toBe(2);
  expect(vtt).toBe('WEBVTT\n\n00:00:01.500 --> 00:00:03.000\nHello <i>world</i>\nalert(1)there\n\n01:02:03.400 --> 01:02:05.000\nLate line\n');
  const webvtt = 'WEBVTT - title\n\nNOTE a note\n\nSTYLE\n::cue { color: red }\n\nintro\n00:00.000 --> 00:02.000 align:start\nHi --> there <c.yellow>you</c>\n';
  expect(toWebVtt(webvtt).vtt).toBe('WEBVTT\n\n00:00:00.000 --> 00:00:02.000\nHi → there you\n');
  expect(() => toWebVtt('just some text')).toThrow(CaptionError);
});

async function readyVideo(email = 'maker@example.com', handle = 'maker') {
  const c = await signIn(ctx.http, ctx.mail, email);
  const ch = (await c.agent.post('/api/channels').set('Origin', WEB).send({ handle, name: 'Maker' }).expect(201)).body.channel;
  const v = await ctx.prisma.video.create({ data: { channelId: ch.id, title: 'Talk', durationSeconds: 10, status: 'READY', visibility: 'PRIVATE', mediaLocation: 'PRIVATE', hlsMasterKey: 'hls/master.m3u8' } });
  return { agent: c.agent, id: v.id };
}

test('creators add, replace and remove captions per language; viewers get them with the video\'s own access rules', async () => {
  const { agent, id } = await readyVideo();
  const put = (lang: string, body: string | Buffer) => agent.put(`/api/hub/videos/${id}/captions/${lang}`).set('Origin', WEB).set('Content-Type', 'application/x-subrip').send(body);
  await put('xx', '1\n00:00:01,000 --> 00:00:02,000\nHi\n').expect(400);
  await put('en', 'nothing useful').expect(400);
  await put('en', Buffer.alloc(1024 * 1024 + 10, 'a')).expect(400);
  const other = await signIn(ctx.http, ctx.mail, 'other@example.com');
  const otherPut = () => other.agent.put(`/api/hub/videos/${id}/captions/en`).set('Origin', WEB).set('Content-Type', 'text/vtt').send('WEBVTT\n\n00:00.000 --> 00:01.000\nx\n');
  await otherPut().expect(403); // not a creator
  await other.agent.post('/api/channels').set('Origin', WEB).send({ handle: 'other', name: 'Other' }).expect(201);
  await otherPut().expect(404); // another creator's video

  const saved = (await put('en', '1\n00:00:01,000 --> 00:00:02,000\nHello\n').expect(200)).body.video;
  expect(saved.captions).toEqual([expect.objectContaining({ language: 'en', source: 'UPLOADED', cues: 1, url: `/api/videos/${id}/captions/en.vtt` })]);
  expect(existsSync(join(storageDir, 'prv', id, 'captions', 'en.vtt'))).toBe(true);

  // Private: only the owner; the watch data lists the track.
  const own = await agent.get(`/api/videos/${id}/captions/en.vtt`).expect(200);
  expect(own.headers['content-type']).toContain('text/vtt');
  expect(own.text).toBe('WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nHello\n');
  await request(ctx.http).get(`/api/videos/${id}/captions/en.vtt`).expect(404);
  expect((await agent.get(`/api/videos/${id}`)).body.video.captions).toEqual([{ language: 'en', auto: false, url: `/api/videos/${id}/captions/en.vtt` }]);

  // Public: anyone, cacheable. Unknown language: 404.
  await ctx.prisma.video.update({ where: { id }, data: { visibility: 'PUBLIC', mediaLocation: 'PUBLIC', publishedAt: new Date() } });
  await put('en', 'WEBVTT\n\n00:00.000 --> 00:03.000\nHello again\n').expect(200);
  const pub = await request(ctx.http).get(`/api/videos/${id}/captions/en.vtt`).expect(200);
  expect(pub.headers['cache-control']).toBe('public, max-age=300');
  expect(pub.text).toContain('Hello again');
  await request(ctx.http).get(`/api/videos/${id}/captions/fr.vtt`).expect(404);
  await request(ctx.http).get(`/api/videos/${id}/captions/../../x`).expect(404);

  expect((await agent.delete(`/api/hub/videos/${id}/captions/en`).set('Origin', WEB).expect(200)).body.video.captions).toEqual([]);
  expect(existsSync(join(storageDir, 'pub', id, 'captions', 'en.vtt'))).toBe(false);
  await agent.delete(`/api/hub/videos/${id}/captions/en`).set('Origin', WEB).expect(404);
});

test('automatic captions after processing: language detected, stored as automatic; an upload replaces them; uploads are never overwritten', async () => {
  const clip = join(dir, 'talk.mp4');
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=25:duration=4', '-f', 'lavfi', '-i', 'sine=frequency=300:duration=4', '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', '-shortest', clip]);
  const c = await signIn(ctx.http, ctx.mail, 'maker@example.com');
  await c.agent.post('/api/channels').set('Origin', WEB).send({ handle: 'maker', name: 'Maker' }).expect(201);
  const data = readFileSync(clip);
  const start = (await c.agent.post('/api/uploads').set('Origin', WEB).send({ fileName: 'talk.mp4', sizeBytes: data.length }).expect(201)).body;
  const urls = (await c.agent.post(`/api/uploads/${start.videoId}/parts`).set('Origin', WEB).send({ partNumbers: [1] }).expect(200)).body.urls;
  const etag = (await c.agent.put(urls[1].replace(WEB, '')).set('Origin', WEB).set('Content-Type', 'application/octet-stream').send(data).expect(200)).headers.etag;
  await c.agent.post(`/api/uploads/${start.videoId}/complete`).set('Origin', WEB).send({ parts: [{ partNumber: 1, etag }] }).expect(200);
  const id = start.videoId as string;

  let caps: any[] = [];
  for (let i = 0; i < 200 && caps.length < 2; i++) { await new Promise((r) => setTimeout(r, 300)); caps = (await c.agent.get(`/api/hub/videos/${id}`)).body.video.captions; }
  // In the language spoken, and translated into English.
  expect(caps).toEqual(expect.arrayContaining([expect.objectContaining({ language: 'sw', source: 'AUTO', cues: 2 }), expect.objectContaining({ language: 'en', source: 'AUTO', cues: 2 })]));
  expect(readFileSync(argsLog, 'utf8')).toContain('-l auto');
  expect(readFileSync(argsLog, 'utf8')).toContain('-l sw -tr');
  expect((await c.agent.get(`/api/videos/${id}/captions/en.vtt`).expect(200)).text).toContain('Good morning');
  const vtt = (await c.agent.get(`/api/videos/${id}/captions/sw.vtt`).expect(200)).text;
  expect(vtt).toBe('WEBVTT\n\n00:00:00.000 --> 00:00:02.000\nHabari za asubuhi\n\n00:00:02.000 --> 00:00:04.000\nKaribu\n');
  expect(existsSync(join(storageDir, 'prv', id, 'captions', 'sw.auto.vtt'))).toBe(true);
  expect(existsSync(join(ctx.config.media.scratchDir, `${id}.speech.wav`))).toBe(false); // cleaned up
  expect((await c.agent.get(`/api/videos/${id}`)).body.video.captions).toEqual([{ language: 'en', auto: true, url: `/api/videos/${id}/captions/en.vtt` }, { language: 'sw', auto: true, url: `/api/videos/${id}/captions/sw.vtt` }]);

  // The creator's own file replaces the automatic one (and its file).
  await c.agent.put(`/api/hub/videos/${id}/captions/sw`).set('Origin', WEB).set('Content-Type', 'text/vtt').send('WEBVTT\n\n00:00.000 --> 00:04.000\nHabari, rafiki\n').expect(200);
  expect(existsSync(join(storageDir, 'prv', id, 'captions', 'sw.auto.vtt'))).toBe(false);

  // Running again (e.g. re-processing) with the video's language set: Whisper is told it, and the upload stays.
  await ctx.prisma.video.update({ where: { id }, data: { language: 'sw' } });
  const { MediaJobs } = await import('../src/media/jobs');
  const { STORAGE } = await import('../src/media/queue');
  await new MediaJobs(ctx.prisma, ctx.app.get(STORAGE), ctx.config, null).transcode(id, true);
  expect((await c.agent.get(`/api/videos/${id}/captions/sw.vtt`)).text).toContain('Habari, rafiki');
  await ctx.prisma.video.update({ where: { id }, data: { language: 'fr' } });
  await new MediaJobs(ctx.prisma, ctx.app.get(STORAGE), ctx.config, null).transcode(id, true);
  expect(readFileSync(argsLog, 'utf8')).toContain('-l fr');
  expect((await c.agent.get(`/api/hub/videos/${id}`)).body.video.captions.map((x: any) => `${x.language}:${x.source}`)).toEqual(['en:AUTO', 'fr:AUTO', 'sw:UPLOADED']);
}, 180_000);

test('with an Anthropic key: Claude Haiku translates the subtitles into English, then checks what is said (and uploaded subtitles) after publishing', async () => {
  await saveSecrets(ctx.prisma, ctx.config, { ANTHROPIC_API_KEY: 'sk-ant-api03-test0123456789abcdefghijklmnop' }, 'test');
  writeFileSync(argsLog, '');
  const clip = join(dir, 'talk2.mp4');
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=25:duration=4', '-f', 'lavfi', '-i', 'sine=frequency=300:duration=4', '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', '-shortest', clip]);
  const c = await signIn(ctx.http, ctx.mail, 'speaker@example.com');
  await c.agent.post('/api/channels').set('Origin', WEB).send({ handle: 'speaker', name: 'Speaker' }).expect(201);
  const data = readFileSync(clip);
  const start = (await c.agent.post('/api/uploads').set('Origin', WEB).send({ fileName: 'talk2.mp4', sizeBytes: data.length }).expect(201)).body;
  const urls = (await c.agent.post(`/api/uploads/${start.videoId}/parts`).set('Origin', WEB).send({ partNumbers: [1] }).expect(200)).body.urls;
  const etag = (await c.agent.put(urls[1].replace(WEB, '')).set('Origin', WEB).set('Content-Type', 'application/octet-stream').send(data).expect(200)).headers.etag;
  await c.agent.post(`/api/uploads/${start.videoId}/complete`).set('Origin', WEB).send({ parts: [{ partNumber: 1, etag }] }).expect(200);
  const id = start.videoId as string;

  let held = null as Date | null;
  for (let i = 0; i < 200 && !held; i++) { await new Promise((r) => setTimeout(r, 300)); held = (await ctx.prisma.video.findUniqueOrThrow({ where: { id } })).reviewHoldAt; }
  // English subtitles by Claude, line by line with the same timings (Whisper did not translate).
  expect((await c.agent.get(`/api/videos/${id}/captions/en.vtt`).expect(200)).text).toBe('WEBVTT\n\n00:00:00.000 --> 00:00:02.000\nEN:Habari za asubuhi\n\n00:00:02.000 --> 00:00:04.000\nEN:Karibu\n');
  expect(readFileSync(argsLog, 'utf8')).not.toContain('-tr');
  const translate = claudeCalls.find((x) => x.text.includes('<lines>'))!;
  expect(translate).toMatchObject({ model: 'claude-haiku-5-5' });
  expect(translate.text).toContain('Spoken language: sw');
  // Then the moderator read what is said and its translation: the published video is hidden, the creator told why.
  const check = claudeCalls.find((x) => x.text.startsWith('What is said'))!;
  expect(check.text).toContain('Habari za asubuhi');
  expect(check.text).toContain('English translation:\nEN:Habari za asubuhi');
  expect(held).not.toBeNull();
  expect(await ctx.prisma.video.findUniqueOrThrow({ where: { id } })).toMatchObject({ safetyDecision: 'reject', safetyReason: 'What is said threatens a person.' });
  await request(ctx.http).get(`/api/videos/${id}`).expect(404);

  // Subtitles a creator uploads are checked the same way.
  claudeCalls = [];
  await c.agent.put(`/api/hub/videos/${id}/captions/fr`).set('Origin', WEB).set('Content-Type', 'text/vtt').send('WEBVTT\n\n00:00.000 --> 00:04.000\nBonjour à tous\n').expect(200);
  for (let i = 0; i < 50 && !claudeCalls.some((x) => x.text.startsWith('What is said')); i++) await new Promise((r) => setTimeout(r, 100));
  expect(claudeCalls.find((x) => x.text.startsWith('What is said'))?.text).toContain('Bonjour à tous');
}, 180_000);
