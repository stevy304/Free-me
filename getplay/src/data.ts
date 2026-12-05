/** Sample clips: the scenes are generated art, not real videos, so the layout can be judged before a video service is connected. */
export interface Clip {
  id: string;
  handle: string;
  name: string;
  title: string;
  likes: number;
  comments: number;
  saves: number;
  shares: number;
  /** Three colours the generated scene is painted with. */
  palette: [string, string, string];
}

export const CLIPS: Clip[] = [
  { id: 'c1', handle: 'amani.films', name: 'Amani Films', title: 'Sunrise over the hills, shot on a phone with no filter at all. Wait for the last second.', likes: 124_300, comments: 2_841, saves: 9_120, shares: 4_410, palette: ['#ff3d81', '#ff9a3d', '#3d5bff'] },
  { id: 'c2', handle: 'kitchen.kigali', name: 'Kitchen Kigali', title: 'A three-ingredient street snack in under a minute. Yes, really, and it costs almost nothing.', likes: 88_900, comments: 1_320, saves: 21_700, shares: 3_005, palette: ['#c6ff3d', '#2fd1a0', '#0f5c4a'] },
  { id: 'c3', handle: 'dance.break', name: 'Dance Break', title: 'Two buses, one rainy corner and a dance that was never planned.', likes: 302_000, comments: 7_190, saves: 15_800, shares: 18_200, palette: ['#3d5bff', '#8b3dff', '#ff3d81'] },
  { id: 'c4', handle: 'fix.it.slow', name: 'Fix It Slow', title: 'Fixing a bike chain the lazy way, with one tool you already own.', likes: 41_250, comments: 604, saves: 12_030, shares: 1_120, palette: ['#ffcf3d', '#ff6a3d', '#7a1f3d'] },
  { id: 'c5', handle: 'roof.garden', name: 'Roof Garden', title: 'Rooftop garden, week 12: the tomatoes finally listened.', likes: 19_870, comments: 288, saves: 3_940, shares: 540, palette: ['#3dffb0', '#c6ff3d', '#1b6b3a'] },
  { id: 'c6', handle: 'train.sketches', name: 'Train Sketches', title: 'Sketching strangers on the evening train, one stop at a time.', likes: 66_410, comments: 1_975, saves: 8_800, shares: 2_260, palette: ['#ff3d81', '#3d5bff', '#0a0a2f'] },
];

export interface Comment { id: string; handle: string; text: string; likes: number; ago: string }

export const SAMPLE_COMMENTS: Comment[] = [
  { id: 'k1', handle: 'mutesi_', text: 'The last second got me. Watched it four times.', likes: 1204, ago: '2h' },
  { id: 'k2', handle: 'jean.paul', text: 'How did you get that light? Teach us!', likes: 311, ago: '3h' },
  { id: 'k3', handle: 'ineza.k', text: 'Sharing this with my whole family group.', likes: 96, ago: '5h' },
  { id: 'k4', handle: 'tech.with.eric', text: 'Part two please. Nobody explains it this simply.', likes: 58, ago: '8h' },
  { id: 'k5', handle: 'diane_r', text: 'Saved. Trying this on the weekend.', likes: 23, ago: '1d' },
];
