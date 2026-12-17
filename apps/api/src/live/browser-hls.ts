import { join } from 'node:path';

export interface BrowserRendition { playlist: string; width: number; height: number; bitrate: number; maxrate: number; audio: number; threads: number; bandwidth: number }
/** What a browser broadcast is: a video show, or an audio podcast (a still picture with a sound visualizer). */
export type LiveFormat = 'video' | 'podcast';
export const LIVE_FORMATS: LiveFormat[] = ['video', 'podcast'];
export const LIVE_QUALITIES = [720, 1080] as const;
/** The audio-only stream of a podcast: listeners on weak or costly data hear the show for about 130 kbps. */
export const AUDIO_PLAYLIST = 'audio.m3u8';
export const AUDIO_KBPS = 128;

const R360: BrowserRendition = { playlist: '360p.m3u8', width: 640, height: 360, bitrate: 450, maxrate: 600, audio: 64, threads: 1, bandwidth: 740_000 };
const R720: BrowserRendition = { playlist: '720p.m3u8', width: 1280, height: 720, bitrate: 2000, maxrate: 2500, audio: 96, threads: 2, bandwidth: 2_900_000 };
const R1080: BrowserRendition = { playlist: '1080p.m3u8', width: 1920, height: 1080, bitrate: 4500, maxrate: 5400, audio: 128, threads: 3, bandwidth: 6_000_000 };
/** A podcast's picture hardly moves, so it needs a fraction of the bits, and the sound gets more. */
const P720: BrowserRendition = { playlist: '720p.m3u8', width: 1280, height: 720, bitrate: 700, maxrate: 1000, audio: AUDIO_KBPS, threads: 1, bandwidth: 1_150_000 };

/** The default ladder (720p shows). */
export const browserRenditions = [R360, R720] as const;

/**
 * The qualities a browser broadcast is encoded to, like the big platforms do: 360p for weak connections up to the
 * show's top quality (1080p for Premium and partner Spaces). A podcast gets one light picture rendition plus an
 * audio-only stream (`AUDIO_PLAYLIST`).
 */
export function browserLadder(format: LiveFormat = 'video', quality = 720): BrowserRendition[] {
  if (format === 'podcast') return [P720];
  return quality >= 1080 ? [R360, R720, R1080] : [R360, R720];
}

/** `segmentSeconds`: 2 normally; 1 for low latency (a keyframe every segment, so players can start on any of them). */
export function browserLiveArgs(dir: string, segmentSeconds: 1 | 2 = 2, format: LiveFormat = 'video', quality = 720) {
  const ladder = browserLadder(format, quality);
  const fps = format === 'podcast' ? 15 : 30;
  const filters = ladder.map(({ width, height }, i) =>
    `[v${i}]scale=${width}:${height}:force_original_aspect_ratio=decrease:force_divisible_by=2,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2,setsar=1[out${i}]`);
  const split = ladder.length > 1 ? `split=${ladder.length}${ladder.map((_, i) => `[v${i}]`).join('')}` : 'null[v0]';
  const hls = (segments: string, playlist: string) => [
    '-f', 'hls', '-hls_time', String(segmentSeconds), '-hls_playlist_type', 'event', '-hls_flags', 'independent_segments',
    '-hls_segment_filename', join(dir, segments), join(dir, playlist),
  ];
  return [
    '-hide_banner', '-loglevel', 'error', '-probesize', '256k', '-analyzeduration', '1000000', '-fflags', '+genpts', '-i', 'pipe:0',
    '-filter_complex_threads', '1', '-filter_complex', `[0:v]fps=${fps},${split};${filters.join(';')}`,
    ...ladder.flatMap((rendition, i) => [
      '-map', `[out${i}]`, '-map', '0:a:0?',
      '-c:v', 'libx264', '-threads:v', String(rendition.threads), '-preset', 'veryfast', '-tune', 'zerolatency', '-profile:v', rendition.height >= 1080 ? 'high' : 'main', '-pix_fmt', 'yuv420p',
      '-g', String(fps * segmentSeconds), '-keyint_min', String(fps * segmentSeconds), '-sc_threshold', '0', '-flags', '+cgop',
      '-b:v', `${rendition.bitrate}k`, '-maxrate', `${rendition.maxrate}k`, '-bufsize', `${rendition.maxrate * 2}k`,
      '-c:a', 'aac', '-b:a', `${rendition.audio}k`, '-ar', '48000', '-ac', '2',
      ...hls(`${rendition.height}p_%05d.ts`, rendition.playlist),
    ]),
    // The podcast's sound alone, for "Listen only".
    ...(format === 'podcast' ? ['-map', '0:a:0', '-vn', '-c:a', 'aac', '-b:a', `${AUDIO_KBPS}k`, '-ar', '48000', '-ac', '2', ...hls('audio_%05d.ts', AUDIO_PLAYLIST)] : []),
  ];
}

export function browserLiveMaster(ladder: BrowserRendition[] = [...browserRenditions], fps = 30) {
  return [
    '#EXTM3U', '#EXT-X-VERSION:3', '#EXT-X-INDEPENDENT-SEGMENTS',
    ...ladder.flatMap(({ width, height, bandwidth, playlist }) => [
      `#EXT-X-STREAM-INF:BANDWIDTH=${bandwidth},RESOLUTION=${width}x${height},FRAME-RATE=${fps}.000`, playlist,
    ]),
    '',
  ].join('\n');
}
