import { useLayoutEffect, useRef, useState } from 'react';
import { Music2 } from 'lucide-react';
import type { MotionValue } from 'framer-motion';
import type { Clip } from '../data';
import type { Live } from '../hooks';
import { ActionRail, Verified } from './ActionRail';
import { VideoPlayer } from './VideoPlayer';
import type { From } from '../playback-counts';

const soundLine = (c: Clip) => {
  const s = c.moment?.sound;
  if (!s || s.kind === 'original') return `Original sound · ${c.channel.name}`;
  return s.kind === 'licensed' ? `${s.title} · @${s.owner}` : s.title;
};

/** One video, one screen: the picture, the caption bottom-left, and the action rail on the right. */
export function VideoCard({ clip, index, active, near, live, muted, onMutedChange, progress, onLike, onDoubleTapLike, onComment, onSave, onShare, onFollow, from }: {
  from?: From;
  clip: Clip; index: number; active: boolean; near: boolean; live: Live; muted: boolean; onMutedChange: (m: boolean) => void; progress: MotionValue<number>;
  onLike: () => void; onDoubleTapLike: (at: number) => void; onComment: () => void; onSave: () => void; onShare: () => void; onFollow: () => void;
}) {
  const [more, setMore] = useState(false);
  const text = clip.moment?.description?.trim() || clip.title;
  // "more" only when the text is really cut off.
  const box = useRef<HTMLParagraphElement>(null);
  const [cut, setCut] = useState(false);
  useLayoutEffect(() => { const el = box.current; if (el && !more) setCut(el.scrollHeight > el.clientHeight + 1); }, [text, more]);

  return (
    <section data-index={index} aria-label={`Video by ${clip.channel.name}: ${clip.title}`} aria-current={active || undefined}
      className="relative h-full w-full shrink-0 snap-start snap-always overflow-hidden">
      <VideoPlayer clip={clip} active={active} near={near} muted={muted} onMutedChange={onMutedChange} progress={progress} onLike={onDoubleTapLike} from={from} />
      {/* Darkens the bottom so the caption stays readable on any picture. */}
      <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-3/5 bg-gradient-to-t from-black/80 via-black/35 to-transparent" />
      <ActionRail clip={clip} live={live} onLike={onLike} onComment={onComment} onSave={onSave} onShare={onShare} onFollow={onFollow} />
      <div className="absolute bottom-[96px] left-3 right-16 z-10 sm:bottom-[108px] sm:left-4 sm:right-20 lg:bottom-6" onClick={(e) => e.stopPropagation()}>
        <p className="flex items-center gap-1.5 font-semibold text-shadow">@{clip.channel.handle}<Verified badge={clip.channel.badge} /></p>
        <p ref={box} className={`mt-1 whitespace-pre-line text-[15px] leading-snug text-shadow ${more ? 'max-h-[40dvh] overflow-y-auto' : 'line-clamp-2'}`}>{text}</p>
        {clip.moment?.tags.length ? <p className="mt-1 line-clamp-1 text-[14px] font-semibold text-white/90 text-shadow">{clip.moment.tags.slice(0, 4).map((t) => `#${t}`).join(' ')}</p> : null}
        {(cut || more) && (
          <button type="button" onClick={() => setMore((m) => !m)} aria-expanded={more} className="mt-0.5 min-h-11 text-[14px] font-semibold text-lime text-shadow">{more ? 'less' : 'more'}</button>
        )}
        <p className="mt-1 flex max-w-[85%] items-center gap-2 text-[13px] text-white/90 text-shadow">
          <Music2 size={14} aria-hidden className="shrink-0" /><span className="truncate">{soundLine(clip)}</span>
        </p>
      </div>
    </section>
  );
}
