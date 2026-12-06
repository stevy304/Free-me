import { useEffect, useMemo, useRef, useState } from 'react';
import { api, type MomentAd } from '../api';
import { AdCard } from './AdCard';
import type { MotionValue } from 'framer-motion';
import { RotateCw } from 'lucide-react';
import type { Clip } from '../data';
import type { Live } from '../hooks';
import { GlassCard } from './GlassCard';
import { VideoCard } from './VideoCard';

/** One ad after this many videos (as on the web app's Moments). */
const AD_EVERY = 6;
type Row = { kind: 'clip'; clip: Clip; i: number } | { kind: 'ad'; ad: MomentAd; after: string; slot: number };

/**
 * A full-height, snap-scrolling column: one video per screen, with a paid ad after every AD_EVERY videos when `ads`
 * is on (asked for just before it is reached; none for Plus members or when no campaign can show). Arrow keys move between videos; the next page loads
 * while three videos are still left, so scrolling never waits.
 */
export function Feed({ clips, initial = 0, active, onActive, live, muted, onMutedChange, progress, loading, error, done, onMore, onRetry,
  onLike, onDoubleTapLike, onSave, onFollow, onComment, onShare, ads: showAds = false }: {
  ads?: boolean; clips: Clip[]; initial?: number; active: number; onActive: (i: number) => void; live: (c: Clip) => Live;
  muted: boolean; onMutedChange: (m: boolean) => void; progress: MotionValue<number>;
  loading: boolean; error: string | null; done: boolean; onMore: () => void; onRetry: () => void;
  onLike: (c: Clip) => void; onDoubleTapLike: (c: Clip, at: number) => void; onSave: (c: Clip) => void; onFollow: (c: Clip) => void; onComment: (c: Clip) => void; onShare: (c: Clip) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  // The screen on view (a video or an ad); `active` stays the last video, for the rest of the app.
  const [pos, setPos] = useState(initial);
  const [ads, setAds] = useState<Record<number, MomentAd | null>>({});
  // An ad on screen holds the feed still until it can be skipped.
  const [locked, setLocked] = useState(false);
  const lockedRef = useRef(false); lockedRef.current = locked;
  const next = (p: number) => { setLocked(false); const root = box.current!; requestAnimationFrame(() => root.scrollTo({ top: (p + 1) * root.clientHeight, behavior: 'smooth' })); };
  const rows = useMemo(() => {
    const out: Row[] = [];
    clips.forEach((clip, i) => {
      out.push({ kind: 'clip', clip, i });
      const slot = (i + 1) / AD_EVERY;
      if (Number.isInteger(slot) && ads[slot]) out.push({ kind: 'ad', ad: ads[slot]!, after: clip.id, slot });
    });
    return out;
  }, [clips, ads]);
  const onActiveRef = useRef(onActive); onActiveRef.current = onActive;
  const rowsRef = useRef(rows); rowsRef.current = rows;

  // The next ad is asked for three videos before its place.
  useEffect(() => {
    if (!showAds) return;
    const seen = active + 1;
    const slot = Math.floor(seen / AD_EVERY) + 1;
    if (seen < slot * AD_EVERY - 3 || slot in ads || clips.length < slot * AD_EVERY) return;
    setAds((a) => ({ ...a, [slot]: null }));
    api.momentAd().then((r) => { if (r.ad?.playbackUrl) setAds((a) => ({ ...a, [slot]: r.ad })); }).catch(() => undefined);
  }, [showAds, active, ads, clips.length]);

  // Opens on a chosen video (from Explore) without animating there.
  useEffect(() => { const root = box.current!; root.scrollTo({ top: initial * root.clientHeight, behavior: 'instant' }); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const root = box.current!;
    const seen = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        const p = Number((e.target as HTMLElement).dataset.index);
        setPos(p);
        const row = rowsRef.current[p];
        if (row?.kind === 'clip') onActiveRef.current(row.i);
      }
    }, { root, threshold: 0.6 });
    root.querySelectorAll('[data-index]').forEach((el) => seen.observe(el));
    return () => seen.disconnect();
  }, [rows.length]);

  useEffect(() => { if (active >= clips.length - 3) onMore(); }, [active, clips.length, onMore]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLElement && /^(INPUT|TEXTAREA)$/.test(e.target.tagName)) return;
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'j' && e.key !== 'k') return;
      e.preventDefault();
      if (lockedRef.current) return;
      const root = box.current!;
      root.scrollBy({ top: (e.key === 'ArrowDown' || e.key === 'j' ? 1 : -1) * root.clientHeight, behavior: 'smooth' });
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);

  return (
    <div ref={box} className={`scrollbar-none h-full snap-y snap-mandatory overscroll-contain ${locked ? 'touch-none overflow-hidden' : 'overflow-y-auto'}`} tabIndex={0} aria-label="Video feed" aria-busy={loading}>
      {rows.map((row, p) => row.kind === 'ad'
        ? <AdCard key={`ad-${row.slot}`} ad={row.ad} after={row.after} index={p} active={p === pos} muted={muted} onMutedChange={onMutedChange} progress={progress}
          onLock={(l) => { if (p === pos || !l) setLocked(l); }} onSkip={() => next(p)} />
        : <VideoCard key={row.clip.id} clip={row.clip} index={p} active={p === pos} near={Math.abs(p - pos) === 1} live={live(row.clip)}
          muted={muted} onMutedChange={onMutedChange} progress={progress}
          onLike={() => onLike(row.clip)} onDoubleTapLike={(at) => onDoubleTapLike(row.clip, at)} onSave={() => onSave(row.clip)} onFollow={() => onFollow(row.clip)}
          onComment={() => onComment(row.clip)} onShare={() => onShare(row.clip)} />)}
      {(loading || error || (done && clips.length > 0)) && (
        <section className="grid h-full snap-start place-items-center p-6 pb-32 lg:pb-6">
          {error ? (
            <GlassCard className="max-w-xs p-6 text-center" role="alert">
              <p className="font-semibold">{error}</p>
              <button type="button" onClick={onRetry} className="glass glass-interactive mx-auto mt-4 flex min-h-11 items-center gap-2 rounded-full px-5 font-semibold"><RotateCw size={18} aria-hidden /> Try again</button>
            </GlassCard>
          ) : loading ? (
            <span className="gp-spinner h-12 w-12 rounded-full border-[3px] border-white/25 border-t-lime" role="status" aria-label="Loading videos" />
          ) : (
            <GlassCard className="max-w-xs p-6 text-center">
              <p className="font-display text-[18px] font-bold">You are all caught up</p>
              <p className="mt-2 text-[14px] text-white/85">New videos land here as creators post them.</p>
            </GlassCard>
          )}
        </section>
      )}
    </div>
  );
}
