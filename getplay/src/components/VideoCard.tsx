import { useState } from 'react';
import type { Clip } from '../data';
import { ActionRail, type RailState } from './ActionRail';
import { VideoScene } from './VideoScene';

/** One video, one screen: the scene, the caption bottom-left, and the action rail on the right. */
export function VideoCard({ clip, index, active, state, onLike, onComment, onSave, onShare, onFollow }: {
  clip: Clip; index: number; active: boolean; state: RailState;
  onLike: () => void; onComment: () => void; onSave: () => void; onShare: () => void; onFollow: () => void;
}) {
  const [more, setMore] = useState(false);
  return (
    <section data-index={index} aria-label={`Video by ${clip.name}`} className="relative h-full w-full shrink-0 snap-start snap-always overflow-hidden">
      <VideoScene clip={clip} active={active} />
      {/* Darkens the bottom so the caption stays readable on any scene. */}
      <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-3/5 bg-gradient-to-t from-black/80 via-black/35 to-transparent" />
      <ActionRail clip={clip} state={state} onLike={onLike} onComment={onComment} onSave={onSave} onShare={onShare} onFollow={onFollow} />
      <div className="absolute bottom-[132px] left-4 right-20 z-10 lg:bottom-6">
        <p className="font-semibold text-shadow">@{clip.handle}</p>
        <p className={`mt-1 text-[15px] leading-snug text-shadow ${more ? '' : 'line-clamp-2'}`}>{clip.title}</p>
        <button type="button" onClick={() => setMore((m) => !m)} aria-expanded={more} className="mt-1 min-h-11 text-[14px] font-semibold text-lime text-shadow">{more ? 'less' : 'more'}</button>
      </div>
    </section>
  );
}
