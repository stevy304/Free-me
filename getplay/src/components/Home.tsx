import { useEffect, useMemo, useState } from 'react';
import { Clapperboard, RotateCw, Search } from 'lucide-react';
import { api, ApiError, type HomeFeed, type VideoCard } from '../api';
import { DEMO_CLIPS, toClip, type Clip } from '../data';
import { ago, count } from '../lib';
import { Avatar, Verified } from './ActionRail';
import { GlassCard } from './GlassCard';
import { Logo } from './Logo';
import { VideoScene } from './VideoScene';

/** 754 -> "12:34", 3725 -> "1:02:05" */
export const clock = (seconds: number | null) => {
  if (!seconds && seconds !== 0) return '';
  const s = Math.round(seconds); const h = Math.floor(s / 3600); const m = Math.floor((s % 3600) / 60); const r = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`;
};
export const meta = (v: VideoCard) => [`${count(Number(v.viewCount))} views`, v.publishedAt ? ago(v.publishedAt) : null].filter(Boolean).join(' · ');

/** One video like a video site: the 16:9 picture with its length, then the creator's picture, the title and the numbers. */
export function VideoRow({ v, onOpen, big }: { v: VideoCard; onOpen: () => void; big?: boolean }) {
  const [broken, setBroken] = useState(false);
  const thumb = big ? v.thumbnailUrl ?? v.thumbnailSmallUrl : v.thumbnailSmallUrl ?? v.thumbnailUrl;
  return (
    <button type="button" onClick={onOpen} className="group block w-full text-left" aria-label={`${v.title}, by ${v.channel.name}, ${meta(v)}`}>
      <span className="relative block aspect-video overflow-hidden rounded-2xl bg-white/10 sm:rounded-3xl">
        {thumb && !broken
          ? <img src={thumb} alt="" loading="lazy" onError={() => setBroken(true)} className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]" />
          : <VideoScene clip={toClip(v)} active={false} />}
        {v.durationSeconds ? <span className="absolute bottom-2 right-2 rounded-md bg-black/80 px-1.5 py-0.5 text-[12px] font-semibold tabular-nums">{clock(v.durationSeconds)}</span> : null}
      </span>
      <span className="mt-3 flex gap-3 px-1">
        <Avatar name={v.channel.name} url={v.channel.avatarUrl} size={36} className="mt-0.5" />
        <span className="min-w-0 flex-1">
          <span className={`line-clamp-2 font-semibold leading-snug ${big ? 'text-[17px]' : 'text-[15px]'}`}>{v.title}</span>
          <span className="mt-1 flex items-center gap-1 text-[13px] text-white/70"><span className="truncate">{v.channel.name}</span><Verified badge={v.channel.badge} /></span>
          <span className="block text-[13px] text-white/70">{meta(v)}</span>
        </span>
      </span>
    </button>
  );
}

/** A ribbon of Moments between the videos; picking one opens Moments there. */
function MomentsShelf({ clips, onOpen }: { clips: Clip[]; onOpen: (clips: Clip[], index: number) => void }) {
  if (!clips.length) return null;
  return (
    <section aria-labelledby="home-moments" className="-mx-4 py-2">
      <h2 id="home-moments" className="flex items-center gap-2 px-4 font-display text-[18px] font-bold"><Clapperboard size={20} className="text-clay" aria-hidden />Moments</h2>
      <div aria-hidden className="zigzag mx-4 mt-1.5 w-20" />
      <ul className="scrollbar-none mt-3 flex gap-3 overflow-x-auto px-4 pb-1">
        {clips.map((c, i) => (
          <li key={c.id} className="shrink-0">
            <button type="button" onClick={() => onOpen(clips, i)} aria-label={`Moment: ${c.title}, by ${c.channel.name}`} className="relative block aspect-[9/16] w-[132px] overflow-hidden rounded-2xl bg-white/10">
              {c.thumbnailSmallUrl || c.thumbnailUrl ? <img src={c.thumbnailSmallUrl ?? c.thumbnailUrl!} alt="" loading="lazy" className="h-full w-full object-cover" /> : <VideoScene clip={c} active={false} />}
              <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 to-transparent p-2.5 pt-10 text-left">
                <span className="line-clamp-2 text-[13px] font-semibold leading-snug text-shadow">{c.title}</span>
                <span className="mt-0.5 block text-[12px] text-white/85">{count(Number(c.viewCount))} views</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * Home, like a video site: the creator's longer videos one under another (16:9, with title, creator and views), a
 * ribbon of Moments among them, and topics to narrow it down. Moments themselves play in Moments.
 */
export function Home({ demo, onWatch, onMoment, onSearch }: {
  demo: boolean; onWatch: (v: VideoCard, upNext: VideoCard[]) => void; onMoment: (clips: Clip[], index: number) => void; onSearch: () => void;
}) {
  const [feed, setFeed] = useState<HomeFeed | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [topic, setTopic] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (demo) return;
    let live = true; setError(null);
    api.home().then((f) => { if (live) setFeed(f); }).catch((e: unknown) => { if (live) setError(e instanceof ApiError ? e.message : 'Home did not load.'); });
    return () => { live = false; };
  }, [demo, attempt]);

  // Every video once, in the order a viewer should meet them; a topic keeps only its shelf.
  const { videos, moments, topics } = useMemo(() => {
    if (!feed) return { videos: [] as VideoCard[], moments: [] as Clip[], topics: [] as Array<{ slug: string; name: string }> };
    const seen = new Set<string>(); const out: VideoCard[] = [];
    const add = (list: VideoCard[] | undefined) => { for (const v of list ?? []) if (!v.isShort && v.playbackUrl && !seen.has(v.id)) { seen.add(v.id); out.push(v); } };
    const shelf = topic ? feed.shelves.find((s) => s.category.slug === topic) : null;
    if (shelf) add(shelf.videos);
    else {
      if (feed.spotlight) add([feed.spotlight]);
      add(feed.continueWatching?.map((c) => c.video)); add(feed.fromCreators); add(feed.trending?.videos);
      for (const s of feed.shelves) add(s.videos);
      add(feed.latest);
    }
    return {
      videos: out,
      moments: feed.moments.filter((v) => v.playbackUrl).map(toClip),
      topics: feed.shelves.map((s) => s.category),
    };
  }, [feed, topic]);

  const chip = (on: boolean) => `min-h-9 shrink-0 rounded-full px-4 text-[14px] font-semibold transition-colors ${on ? 'bg-kaolin text-ink' : 'glass text-white/90 hover:text-white'}`;

  return (
    <div className="scrollbar-none h-full overflow-y-auto pb-28 lg:pb-6">
      <header className="sticky top-0 z-10 bg-[rgb(10_10_15/0.82)] pt-[env(safe-area-inset-top)] backdrop-blur-xl">
        <div className="flex min-h-14 items-center justify-between px-4">
          <Logo size={28} />
          <button type="button" onClick={onSearch} aria-label="Search" className="grid h-11 w-11 place-items-center rounded-full hover:bg-white/10"><Search size={22} /></button>
        </div>
        {topics.length > 0 && (
          <div className="scrollbar-none flex gap-2 overflow-x-auto px-4 pb-3" role="tablist" aria-label="Topics">
            <button type="button" role="tab" aria-selected={!topic} onClick={() => setTopic(null)} className={chip(!topic)}>All</button>
            {topics.map((t) => <button key={t.slug} type="button" role="tab" aria-selected={topic === t.slug} onClick={() => setTopic(t.slug)} className={chip(topic === t.slug)}>{t.name}</button>)}
          </div>
        )}
      </header>

      <div className="px-4 pt-2">
        {demo ? (
          <>
            <GlassCard className="mb-6 p-5 text-center">
              <p className="font-semibold">The Getplay API is not reachable</p>
              <p className="mt-1 text-[14px] text-white/80">Videos show here once it is. Meanwhile, here are demo Moments.</p>
            </GlassCard>
            <MomentsShelf clips={DEMO_CLIPS} onOpen={onMoment} />
          </>
        ) : error ? (
          <GlassCard className="mx-auto mt-10 max-w-sm p-6 text-center" role="alert">
            <p className="font-semibold">{error}</p>
            <button type="button" onClick={() => setAttempt((a) => a + 1)} className="glass glass-interactive mx-auto mt-4 flex min-h-11 items-center gap-2 rounded-full px-5 font-semibold"><RotateCw size={18} aria-hidden /> Try again</button>
          </GlassCard>
        ) : !feed ? (
          <ul aria-label="Loading videos" className="space-y-7">
            {[0, 1, 2].map((i) => <li key={i}><div className="gp-shimmer aspect-video rounded-2xl" /><div className="mt-3 flex gap-3"><div className="gp-shimmer h-9 w-9 rounded-full" /><div className="flex-1 space-y-2"><div className="gp-shimmer h-4 rounded" /><div className="gp-shimmer h-3 w-2/3 rounded" /></div></div></li>)}
          </ul>
        ) : (
          <ul className="space-y-7">
            {videos.length === 0 && <li><MomentsShelf clips={moments} onOpen={onMoment} /><p className="mt-6 text-center text-[15px] text-white/80">No longer videos here yet.</p></li>}
            {videos.map((v, i) => (
              <li key={v.id}>
                <VideoRow v={v} big={i === 0} onOpen={() => onWatch(v, videos.filter((x) => x.id !== v.id))} />
                {/* Moments after the second video, as a break between longer ones. */}
                {i === 1 && !topic && <div className="mt-7"><MomentsShelf clips={moments} onOpen={onMoment} /></div>}
              </li>
            ))}
            {videos.length > 0 && videos.length < 2 && !topic && <li><MomentsShelf clips={moments} onOpen={onMoment} /></li>}
          </ul>
        )}
      </div>
    </div>
  );
}
