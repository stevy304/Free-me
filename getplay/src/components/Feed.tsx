import { useEffect, useRef } from 'react';
import type { MotionValue } from 'framer-motion';
import { RotateCw } from 'lucide-react';
import type { Clip } from '../data';
import type { Live } from '../hooks';
import { GlassCard } from './GlassCard';
import { VideoCard } from './VideoCard';

/**
 * A full-height, snap-scrolling column: one video per screen. Arrow keys move between videos; the next page loads
 * while three videos are still left, so scrolling never waits.
 */
export function Feed({ clips, initial = 0, active, onActive, live, muted, onMutedChange, progress, loading, error, done, onMore, onRetry,
  onLike, onDoubleTapLike, onSave, onFollow, onComment, onShare }: {
  clips: Clip[]; initial?: number; active: number; onActive: (i: number) => void; live: (c: Clip) => Live;
  muted: boolean; onMutedChange: (m: boolean) => void; progress: MotionValue<number>;
  loading: boolean; error: string | null; done: boolean; onMore: () => void; onRetry: () => void;
  onLike: (c: Clip) => void; onDoubleTapLike: (c: Clip, at: number) => void; onSave: (c: Clip) => void; onFollow: (c: Clip) => void; onComment: (c: Clip) => void; onShare: (c: Clip) => void;
}) {
  const box = useRef<HTMLDivElement>(null);

  // Opens on a chosen video (from Explore) without animating there.
  useEffect(() => { const root = box.current!; root.scrollTo({ top: initial * root.clientHeight, behavior: 'instant' }); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const root = box.current!;
    const seen = new IntersectionObserver((entries) => {
      for (const e of entries) if (e.isIntersecting) onActive(Number((e.target as HTMLElement).dataset.index));
    }, { root, threshold: 0.6 });
    root.querySelectorAll('[data-index]').forEach((el) => seen.observe(el));
    return () => seen.disconnect();
  }, [onActive, clips.length]);

  useEffect(() => { if (active >= clips.length - 3) onMore(); }, [active, clips.length, onMore]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLElement && /^(INPUT|TEXTAREA)$/.test(e.target.tagName)) return;
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'j' && e.key !== 'k') return;
      e.preventDefault();
      const root = box.current!;
      root.scrollBy({ top: (e.key === 'ArrowDown' || e.key === 'j' ? 1 : -1) * root.clientHeight, behavior: 'smooth' });
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);

  return (
    <div ref={box} className="scrollbar-none h-full snap-y snap-mandatory overflow-y-auto overscroll-contain" tabIndex={0} aria-label="Video feed" aria-busy={loading}>
      {clips.map((clip, i) => (
        <VideoCard key={clip.id} clip={clip} index={i} active={i === active} near={Math.abs(i - active) === 1} live={live(clip)}
          muted={muted} onMutedChange={onMutedChange} progress={progress}
          onLike={() => onLike(clip)} onDoubleTapLike={(at) => onDoubleTapLike(clip, at)} onSave={() => onSave(clip)} onFollow={() => onFollow(clip)}
          onComment={() => onComment(clip)} onShare={() => onShare(clip)} />
      ))}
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
