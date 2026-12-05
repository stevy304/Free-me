import { useEffect, useRef } from 'react';
import type { Clip } from '../data';
import { VideoCard } from './VideoCard';
import type { RailState } from './ActionRail';

/** A full-height, snap-scrolling column: one video per screen. Arrow keys move between videos. */
export function Feed({ clips, initial = 0, active, onActive, states, onLike, onSave, onFollow, onComment, onShare }: {
  clips: Clip[]; initial?: number; active: number; onActive: (i: number) => void; states: Record<string, RailState>;
  onLike: (id: string) => void; onSave: (id: string) => void; onFollow: (id: string) => void; onComment: (id: string) => void; onShare: (id: string) => void;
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
  }, [onActive]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLElement && /^(INPUT|TEXTAREA)$/.test(e.target.tagName)) return;
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      e.preventDefault();
      const root = box.current!;
      root.scrollBy({ top: (e.key === 'ArrowDown' ? 1 : -1) * root.clientHeight, behavior: 'smooth' });
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);

  return (
    <div ref={box} className="scrollbar-none h-full snap-y snap-mandatory overflow-y-auto overscroll-contain" tabIndex={0} aria-label="Video feed">
      {clips.map((clip, i) => (
        <VideoCard key={clip.id} clip={clip} index={i} active={i === active} state={states[clip.id]}
          onLike={() => onLike(clip.id)} onSave={() => onSave(clip.id)} onFollow={() => onFollow(clip.id)} onComment={() => onComment(clip.id)} onShare={() => onShare(clip.id)} />
      ))}
    </div>
  );
}
