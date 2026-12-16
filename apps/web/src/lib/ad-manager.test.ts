import assert from 'node:assert/strict';
import { test } from 'node:test';
import { adManagerProblems, adManagerTag, googleAdsTxtLine, setupFromTags } from './ad-manager';

test('Ad Manager tags are built from the network code and ad unit, and read back', () => {
  const video = adManagerTag('21812345678', '/getplay/preroll', 'video');
  const audio = adManagerTag('21812345678', 'getplay/podcast', 'audio');
  const v = new URL(video);
  assert.equal(v.hostname, 'pubads.g.doubleclick.net');
  assert.equal(v.searchParams.get('iu'), '/21812345678/getplay/preroll');
  assert.equal(v.searchParams.get('ad_type'), 'video');
  assert.equal(new URL(audio).searchParams.get('ad_type'), 'audio');
  const line = googleAdsTxtLine('ca-pub-1234567890123456');
  assert.equal(line, 'google.com, pub-1234567890123456, DIRECT, f08c47fec0942fa0');
  assert.deepEqual(setupFromTags(video, audio, [line]), { networkCode: '21812345678', videoUnit: 'getplay/preroll', audioUnit: 'getplay/podcast', publisherId: 'pub-1234567890123456' });
});

test('bad values are explained', () => {
  assert.equal(adManagerProblems({ networkCode: '21812345678', videoUnit: 'getplay/preroll', audioUnit: '', publisherId: '' }).length, 0);
  assert.equal(adManagerProblems({ networkCode: 'abc', videoUnit: 'x y', audioUnit: 'a?b', publisherId: 'pub-1' }).length, 4);
});
