import { Search } from 'lucide-react';
import { forwardRef } from 'react';
import { CLIPS } from '../data';
import { count } from '../lib';
import { GlassCard } from './GlassCard';
import { VideoScene } from './VideoScene';

/** Explore: a search box and a grid of clips. */
export const Explore = forwardRef<HTMLInputElement, { onOpen: (index: number) => void }>(function Explore({ onOpen }, ref) {
  return (
    <div className="scrollbar-none h-full overflow-y-auto px-4 pb-32 pt-[max(1rem,env(safe-area-inset-top))] lg:pb-6">
      <GlassCard className="flex min-h-12 items-center gap-3 rounded-full px-4">
        <Search size={20} aria-hidden />
        <input ref={ref} type="search" aria-label="Search videos and creators" placeholder="Search videos and creators"
          className="min-h-11 flex-1 bg-transparent text-[15px] placeholder:text-white/60 focus:outline-none" />
      </GlassCard>
      <h2 className="mb-3 mt-6 font-display text-[16px] font-bold">Trending now</h2>
      <ul className="grid grid-cols-2 gap-4">
        {CLIPS.map((c, i) => (
          <li key={c.id}>
            <GlassCard interactive className="relative aspect-[3/4] overflow-hidden p-0">
              <button type="button" onClick={() => onOpen(i)} aria-label={`Open video by ${c.name}`} className="absolute inset-0 text-left">
                <VideoScene clip={c} active={false} />
                <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent p-3">
                  <span className="line-clamp-2 block text-[13px] font-semibold text-shadow">{c.title}</span>
                  <span className="mt-1 block text-[12px] text-white/80">@{c.handle} · {count(c.likes)} likes</span>
                </span>
              </button>
            </GlassCard>
          </li>
        ))}
      </ul>
    </div>
  );
});

/** Screens that are not built yet say so plainly. */
export function Soon({ title, text }: { title: string; text: string }) {
  return (
    <div className="grid h-full place-items-center p-6 pb-32 lg:pb-6">
      <GlassCard className="max-w-sm p-8 text-center">
        <h2 className="font-display text-[20px] font-bold">{title}</h2>
        <p className="mt-3 text-[15px] leading-relaxed text-white/85">{text}</p>
      </GlassCard>
    </div>
  );
}
