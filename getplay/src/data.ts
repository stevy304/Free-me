import type { VideoCard } from './api';

/**
 * A clip on screen: a video from the API, or (in demo mode, when no API answers) a generated scene so the design can
 * still be judged. `palette` paints the scene shown while a real video has no picture yet, or has no video at all.
 */
export type Clip = VideoCard & { palette: [string, string, string]; demo?: { likes: number; comments: number } };

const PALETTES: Array<[string, string, string]> = [
  ['#ff3d81', '#ff9a3d', '#3d5bff'], ['#c6ff3d', '#2fd1a0', '#0f5c4a'], ['#3d5bff', '#8b3dff', '#ff3d81'],
  ['#ffcf3d', '#ff6a3d', '#7a1f3d'], ['#3dffb0', '#c6ff3d', '#1b6b3a'], ['#ff3d81', '#3d5bff', '#0a0a2f'],
];

/** The same palette for the same video, every time. */
export function paletteFor(id: string): [string, string, string] {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0;
  return PALETTES[Math.abs(h) % PALETTES.length];
}

export const toClip = (v: VideoCard): Clip => ({ ...v, palette: paletteFor(v.id) });

const demo = (n: number, handle: string, name: string, title: string, likes: number, comments: number): Clip => ({
  id: `demo-${n}`, title, thumbnailUrl: null, thumbnailSmallUrl: null, durationSeconds: 18, isShort: true, viewCount: String(likes * 9),
  publishedAt: null, playbackUrl: null, width: 1080, height: 1920,
  channel: { handle, name, avatarUrl: null, isVerified: false, badge: null },
  moment: { description: title, tags: [], sound: { kind: 'original' }, series: null },
  palette: PALETTES[(n - 1) % PALETTES.length], demo: { likes, comments },
});

/** Shown only when the API cannot be reached, labelled as a demo. */
export const DEMO_CLIPS: Clip[] = [
  demo(1, 'amani.films', 'Amani Films', 'Sunrise over the hills, shot on a phone with no filter at all. Wait for the last second.', 124_300, 2_841),
  demo(2, 'kitchen.kigali', 'Kitchen Kigali', 'A three-ingredient street snack in under a minute. Yes, really, and it costs almost nothing.', 88_900, 1_320),
  demo(3, 'dance.break', 'Dance Break', 'Two buses, one rainy corner and a dance that was never planned.', 302_000, 7_190),
  demo(4, 'fix.it.slow', 'Fix It Slow', 'Fixing a bike chain the lazy way, with one tool you already own.', 41_250, 604),
  demo(5, 'roof.garden', 'Roof Garden', 'Rooftop garden, week 12: the tomatoes finally listened.', 19_870, 288),
  demo(6, 'train.sketches', 'Train Sketches', 'Sketching strangers on the evening train, one stop at a time.', 66_410, 1_975),
];
