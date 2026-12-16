'use client';

import * as Icon from '@/components/icons';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { VideoCard } from './VideoCard';
import { compactNumber } from '@/lib/format';
import { useShell } from '../shell/ShellContext';
import type { VideoCardData, VideoPage } from '@/lib/types';

/** A Moment in a grid: tall like the phone it was made on, its views over the picture (as on a profile in TikTok). */
export function MomentTile({ v, locale }: { v: VideoCardData; locale: string }) {
  return (
    <Link href={`/moments?first=${v.id}`} data-vid={v.id} aria-label={v.title} className="group relative block aspect-[9/16] overflow-hidden rounded-xl bg-surface">
      {v.thumbnailUrl
        ? <img src={v.thumbnailSmallUrl ?? v.thumbnailUrl} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.04]" />
        : <span className="grid h-full place-items-center text-faint"><Icon.Moments size={32} strokeWidth={1.3} /></span>}
      <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-[rgb(20_17_15/0.82)] to-transparent px-2.5 pb-2 pt-10">
        <span className="line-clamp-2 text-[13px] font-semibold leading-tight text-white max-sm:hidden">{v.title}</span>
        <span className="mt-1 flex items-center gap-1 text-[12px] font-semibold text-white/90"><Icon.Play size={13} />{compactNumber(v.viewCount, locale)}</span>
      </span>
    </Link>
  );
}

/** Responsive grid that loads the next page when its end scrolls into view. `moments`: tall tiles, several per row. */
export function VideoGrid({ first, endpoint, moments = false, bleed = true }: { first: VideoPage; endpoint: string; moments?: boolean; bleed?: boolean }) {
  const { locale } = useShell();
  const [videos, setVideos] = useState<VideoCardData[]>(first.videos);
  const [cursor, setCursor] = useState(first.nextCursor);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => { setVideos(first.videos); setCursor(first.nextCursor); }, [first]);
  useEffect(() => {
    if (!cursor || !end.current) return;
    const io = new IntersectionObserver(async ([e]) => {
      if (!e.isIntersecting || loading) return;
      setLoading(true); setError(false);
      try {
        const sep = endpoint.includes('?') ? '&' : '?';
        const r = await fetch(`/api${endpoint}${sep}cursor=${encodeURIComponent(cursor)}`);
        if (!r.ok) throw new Error();
        const d: VideoPage = await r.json();
        setVideos((v) => [...v, ...d.videos.filter((x) => !v.some((y) => y.id === x.id))]);
        setCursor(d.nextCursor);
      } catch { setError(true); } finally { setLoading(false); }
    }, { rootMargin: '600px' });
    io.observe(end.current);
    return () => io.disconnect();
  }, [cursor, endpoint, loading]);

  return (
    <>
      {moments
        ? <div className="grid grid-cols-3 gap-1 sm:grid-cols-4 sm:gap-3 lg:grid-cols-5 xl:grid-cols-6">{videos.map((v) => <MomentTile key={v.id} v={v} locale={locale} />)}</div>
        : <div className="grid grid-cols-1 gap-x-5 gap-y-7 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 min-[2200px]:grid-cols-5">
            {videos.map((v) => <VideoCard key={v.id} v={v} locale={locale} bleed={bleed} />)}
          </div>}
      <div ref={end} className="flex justify-center py-8">
        {loading && <Icon.Spinner className="animate-spin text-muted" />}
        {error && <p className="text-[14px] text-muted">Could not load more videos. Scroll to try again.</p>}
      </div>
    </>
  );
}
