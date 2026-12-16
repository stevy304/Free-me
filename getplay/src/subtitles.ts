import { useCallback, useEffect, useState, type RefObject } from 'react';

/**
 * Subtitles in the glass app, like the web player: the viewer's language when the video has it, else English (every
 * video spoken in another language gets English subtitles). On by default; turning them off is remembered on this
 * device. The text is drawn by the app (not the browser), so it sits above the caption and looks the same everywhere.
 */
interface Cue { start: number; end: number; text: string }

const KEY = 'gp_cc';
const listeners = new Set<(on: boolean) => void>();
const stored = () => { try { return localStorage.getItem(KEY) !== 'off'; } catch { return true; } };

/** Subtitles on or off for the whole app (one switch, remembered). */
export function useSubtitlesOn(): [boolean, () => void] {
  const [on, setOn] = useState(stored);
  useEffect(() => { listeners.add(setOn); return () => { listeners.delete(setOn); }; }, []);
  const toggle = useCallback(() => {
    const next = !stored();
    try { localStorage.setItem(KEY, next ? 'on' : 'off'); } catch { /* private mode */ }
    listeners.forEach((l) => l(next));
  }, []);
  return [on, toggle];
}

const seconds = (t: string) => { const p = t.trim().replace(',', '.').split(':').map(Number); while (p.length < 3) p.unshift(0); return p[0] * 3600 + p[1] * 60 + p[2]; };

/** The cues of a WebVTT file (what the API serves: already clean). */
export function parseVtt(vtt: string): Cue[] {
  const out: Cue[] = [];
  for (const block of vtt.replace(/\r\n?/g, '\n').split(/\n{2,}/)) {
    const lines = block.split('\n');
    const at = lines.findIndex((l) => l.includes('-->'));
    if (at < 0) continue;
    const [a, b] = lines[at].split('-->');
    const text = lines.slice(at + 1).join('\n').replace(/<[^>]+>/g, '').trim();
    if (text) out.push({ start: seconds(a), end: seconds(b.trim().split(/\s/)[0]), text });
  }
  return out;
}

const cache = new Map<string, Promise<Cue[] | null>>();
/** The best subtitles of a video, or null: the viewer's language first, then English. */
function load(id: string): Promise<Cue[] | null> {
  let p = cache.get(id);
  if (!p) {
    const nav = typeof navigator !== 'undefined' ? navigator.language.slice(0, 2).toLowerCase() : 'en';
    p = (async () => {
      for (const lang of [...new Set([nav, 'en'])]) {
        try {
          const r = await fetch(`/api/videos/${id}/captions/${lang}.vtt`, { credentials: 'same-origin' });
          if (r.ok) { const cues = parseVtt(await r.text()); if (cues.length) return cues; }
        } catch { /* offline: try again next time */ cache.delete(id); return null; }
      }
      return null;
    })();
    cache.set(id, p);
  }
  return p;
}

/** The subtitle line showing now for a playing video (empty when off, none, or between lines). */
export function useSubtitles(video: RefObject<HTMLVideoElement | null>, id: string, enabled: boolean) {
  const [on] = useSubtitlesOn();
  const [cues, setCues] = useState<Cue[] | null>(null);
  const [text, setText] = useState('');
  useEffect(() => {
    setCues(null); setText('');
    if (!enabled) return;
    let live = true;
    void load(id).then((c) => { if (live) setCues(c); });
    return () => { live = false; };
  }, [id, enabled]);
  useEffect(() => {
    const v = video.current;
    if (!v || !cues || !on) { setText(''); return; }
    let i = 0;
    const tick = () => {
      const t = v.currentTime;
      if (!(cues[i] && cues[i].start <= t && t < cues[i].end)) i = cues.findIndex((c) => c.start <= t && t < c.end);
      setText(i >= 0 ? cues[i].text : '');
    };
    tick();
    v.addEventListener('timeupdate', tick); v.addEventListener('seeked', tick);
    return () => { v.removeEventListener('timeupdate', tick); v.removeEventListener('seeked', tick); };
  }, [cues, on, video]);
  return { text, has: !!cues?.length };
}
