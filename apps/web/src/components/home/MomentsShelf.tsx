'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import * as Icon from '@/components/icons';
import { Avatar } from '@/components/Avatar';
import { viewsLabel } from '@/lib/format';
import type { VideoCardData } from '@/lib/types';

/**
 * The first thing on Home: a shelf of Moments, tall 9:16 cards that snap as you swipe. About two show on a phone and six on
 * a laptop. Getplay's own look: cut corners (the facet), the clay diamond and the zigzag, the title set in the display face.
 */
export function MomentsShelf({ moments, locale, title, note, open, post, prev, next }: {
  moments: VideoCardData[]; locale: string; title: string; note: string; open: string; post?: string; prev: string; next: string;
}) {
  const rail = useRef<HTMLDivElement>(null);
  const [edge, setEdge] = useState({ start: true, end: false });
  const measure = useCallback(() => {
    const el = rail.current;
    if (!el) return;
    setEdge({ start: el.scrollLeft < 8, end: el.scrollLeft + el.clientWidth >= el.scrollWidth - 8 });
  }, []);
  useEffect(() => {
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [measure]);
  const move = (dir: 1 | -1) => rail.current?.scrollBy({ left: dir * rail.current.clientWidth * 0.85, behavior: 'smooth' });
  const arrow = 'grid h-9 w-9 place-items-center rounded-full border border-line bg-elevated text-ink transition hover:border-[#d65f36] hover:text-[#d65f36] disabled:pointer-events-none disabled:opacity-35';
  const width = 'w-[42vw] max-w-[220px] sm:w-[190px] md:w-[calc((100vw-6rem)/4)] lg:w-[calc((100vw-7rem)/5)] xl:w-[calc((min(100vw,1600px)-8rem)/6)] md:max-w-none';

  return (
    <section aria-labelledby="moments-heading" className="mb-9">
      <div className="mb-3.5 flex items-end justify-between gap-3">
        <div className="flex items-center gap-3">
          <span aria-hidden="true" className="diamond grid h-9 w-9 shrink-0 place-items-center bg-[#d65f36] text-[#fffaf3]"><Icon.Moments size={18} strokeWidth={2} /></span>
          <div>
            <h2 id="moments-heading" className="font-display text-[22px] font-extrabold leading-none sm:text-[24px]">{title}</h2>
            <p className="mt-1 text-[13px] font-medium text-muted">{note}</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => move(-1)} disabled={edge.start} aria-label={prev} className={`${arrow} max-md:hidden`}><Icon.ChevronRight size={18} className="rotate-180" /></button>
          <button type="button" onClick={() => move(1)} disabled={edge.end} aria-label={next} className={`${arrow} max-md:hidden`}><Icon.ChevronRight size={18} /></button>
          <Link href="/moments" className="flex items-center gap-0.5 pl-1 text-[13px] font-semibold text-brand hover:underline">{open}<Icon.ChevronRight size={15} /></Link>
        </div>
      </div>
      <div ref={rail} onScroll={measure} className="no-scrollbar -mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto scroll-px-4 px-4 pb-2 sm:-mx-6 sm:scroll-px-6 sm:px-6 md:gap-4">
        {moments.map((v) => (
          <Link key={v.id} href={`/moments#${v.id}`} data-vid={v.id} aria-label={v.title}
            className={`facet group relative block aspect-[9/16] shrink-0 snap-start overflow-hidden bg-surface ${width}`}>
            {v.thumbnailUrl
              ? <img src={v.thumbnailSmallUrl ?? v.thumbnailUrl} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.04]" />
              : <div className="grid h-full w-full place-items-center text-faint"><Icon.Moments size={40} strokeWidth={1.2} /></div>}
            <div className="absolute inset-0 bg-gradient-to-t from-[rgb(20_17_15/0.92)] via-[rgb(20_17_15/0.15)] via-45% to-[rgb(20_17_15/0.25)]" />
            <span className="facet-sm absolute left-2.5 top-2.5 inline-flex items-center gap-1 bg-[rgb(20_17_15/0.7)] px-2 py-0.5 text-[11.5px] font-semibold text-[#f4ede3] backdrop-blur" suppressHydrationWarning>
              <Icon.Play size={11} className="text-[#e8b04a]" />{viewsLabel(v.viewCount, locale)}
            </span>
            <div className="absolute inset-x-0 bottom-0 p-3">
              <p className="line-clamp-3 font-display text-[14.5px] font-bold leading-[1.22] text-white sm:text-[15.5px]">{v.title}</p>
              <p className="mt-2 flex items-center gap-1.5 text-[12px] text-white/80"><Avatar name={v.channel.name} src={v.channel.avatarUrl} size={18} /><span className="truncate">{v.channel.name}</span></p>
            </div>
            {/* The clay edge that lights up on hover: Getplay's mark, not a play button. */}
            <span aria-hidden="true" className="absolute inset-x-0 bottom-0 h-[3px] origin-left scale-x-0 bg-[#d65f36] transition-transform duration-300 group-hover:scale-x-100" />
          </Link>
        ))}
        {post && (
          <Link href="/moments/new" className={`facet group grid aspect-[9/16] shrink-0 snap-start place-items-center border-2 border-dashed border-line bg-elevated text-center hover:border-[#d65f36] ${width}`}>
            <span className="flex flex-col items-center gap-3 px-4">
              <span className="diamond grid h-12 w-12 place-items-center bg-[#d65f36] text-[#fffaf3] transition-transform group-hover:scale-110"><Icon.Plus size={22} strokeWidth={2.4} /></span>
              <span className="text-[14px] font-semibold">{post}</span>
            </span>
          </Link>
        )}
      </div>
    </section>
  );
}
