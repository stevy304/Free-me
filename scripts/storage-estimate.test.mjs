import test from 'node:test';
import assert from 'node:assert/strict';
import { planVideo } from './storage-estimate.mjs';

const twoHours = { hours: 2, width: 1920, height: 1080, fps: 30, sourceMbps: 8, uploadMbps: 10 };
const close = (a, b, tol = 0.01) => assert.ok(Math.abs(a - b) <= tol, `${a} is not within ${tol} of ${b}`);

test('a 2-hour 1080p video at 8 Mb/s is a 7.2 GB upload in 108 parts of 64 MiB, and fits the 20 GiB limit', () => {
  const p = planVideo(twoHours);
  close(p.sourceGB, 7.2);
  assert.equal(p.upload.partMiB, 64);
  assert.equal(p.upload.parts, 108);
  assert.equal(p.refusedByUploadLimit, false);
  close(p.upload.minutes, 96, 0.5);
});

test('every rung up to 1080p is planned, and the ladder ceiling adds up to 10.56 Mb/s of video plus audio', () => {
  const p = planVideo(twoHours);
  assert.deepEqual(p.rungs, ['144p', '240p', '360p', '480p', '720p', '1080p']);
  // 10,560 kb/s over 7,200 s = 9.504 GB, plus 128 kb/s and 64 kb/s audio = 0.1728 GB.
  close(p.renditionsGB.whenPopular.ceiling, 9.6768);
});

test('before the video is popular only the rungs below 1080p exist, so it starts at about half the storage', () => {
  const p = planVideo(twoHours);
  // 5,560 kb/s over 7,200 s = 5.004 GB, plus audio.
  close(p.renditionsGB.firstDay.ceiling, 5.1768);
  assert.ok(p.renditionsGB.firstDay.typical < p.renditionsGB.whenPopular.typical);
});

test('long videos are cut into 30-second pieces, and the media node needs the source plus its renditions as scratch space', () => {
  const p = planVideo(twoHours);
  assert.equal(p.chunks, 240);
  close(p.scratchGB, 7.2 + 9.6768);
  close(p.keptGBAfterRetention, 9.504 * 0.75 + 0.1728);
});

test('a 4K video from a phone over three hours is refused by the 20 GiB limit instead of failing half way', () => {
  const p = planVideo({ hours: 3, width: 3840, height: 2160, fps: 30, sourceMbps: 60, uploadMbps: 20 });
  assert.equal(p.refusedByUploadLimit, true);
  assert.ok(p.rungs.includes('2160p'));
  assert.ok(p.upload.parts < 10_000);
});

test('rejects missing and nonsensical inputs', () => {
  for (const bad of [undefined, 0, -1, NaN, '2']) assert.throws(() => planVideo({ ...twoHours, hours: bad }));
});
