import { forwardRef, useEffect, useState, type ReactNode } from 'react';
import { BadgeCheck, LogOut, Search, X } from 'lucide-react';
import { api, type SearchResult } from '../api';
import { DEMO_CLIPS, toClip, type Clip } from '../data';
import type { SessionState } from '../hooks';
import { count } from '../lib';
import { Avatar } from './ActionRail';
import { GlassCard } from './GlassCard';
import { VideoScene } from './VideoScene';

function Tile({ clip, onOpen }: { clip: Clip; onOpen: () => void }) {
  const [broken, setBroken] = useState(false);
  const thumb = clip.thumbnailSmallUrl ?? clip.thumbnailUrl;
  return (
    <GlassCard interactive className="relative aspect-[3/4] overflow-hidden p-0">
      <button type="button" onClick={onOpen} aria-label={`Play ${clip.title}, by ${clip.channel.name}`} className="absolute inset-0 text-left">
        {thumb && !broken ? <img src={thumb} alt="" loading="lazy" onError={() => setBroken(true)} className="absolute inset-0 h-full w-full object-cover" /> : <VideoScene clip={clip} active={false} />}
        <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 to-transparent p-3 pt-10">
          <span className="line-clamp-2 block text-[13px] font-semibold text-shadow">{clip.title}</span>
          <span className="mt-1 block text-[12px] text-white/85">@{clip.channel.handle} · {count(Number(clip.viewCount))} views</span>
        </span>
      </button>
    </GlassCard>
  );
}

/** Explore: search (videos and creators, typos forgiven by the API) and, before a search, what is new. */
export const Explore = forwardRef<HTMLInputElement, { demo: boolean; onOpen: (clips: Clip[], index: number) => void }>(function Explore({ demo, onOpen }, ref) {
  const [term, setTerm] = useState('');
  // What is new, for everyone (not the Following feed): the demo clips when the API cannot be reached.
  const [trending, setTrending] = useState<Clip[]>(demo ? DEMO_CLIPS : []);
  useEffect(() => {
    if (demo) { setTrending(DEMO_CLIPS); return; }
    let live = true;
    api.moments(null).then((p) => { if (live) setTrending(p.videos.filter((v) => v.isShort && v.playbackUrl).map(toClip)); }).catch(() => undefined);
    return () => { live = false; };
  }, [demo]);
  const [result, setResult] = useState<SearchResult | null>(null);
  const [state, setState] = useState<'idle' | 'loading' | 'error'>('idle');

  // Searches a moment after typing stops; a newer search always wins.
  useEffect(() => {
    const t = term.trim();
    if (!t || demo) { setResult(null); setState('idle'); return; }
    let live = true;
    setState('loading');
    const timer = window.setTimeout(() => {
      api.search(t).then((r) => { if (live) { setResult(r); setState('idle'); } }).catch(() => { if (live) setState('error'); });
    }, 280);
    return () => { live = false; window.clearTimeout(timer); };
  }, [term, demo]);

  const found = (result?.videos ?? []).filter((v) => v.isShort && v.playbackUrl).map(toClip);
  const local = demo && term.trim() ? trending.filter((c) => `${c.title} ${c.channel.handle} ${c.channel.name}`.toLowerCase().includes(term.trim().toLowerCase())) : null;
  const grid = local ?? (term.trim() ? found : trending);

  return (
    <div className="scrollbar-none h-full overflow-y-auto px-4 pb-32 pt-[max(1rem,env(safe-area-inset-top))] lg:pb-6">
      <GlassCard className="flex min-h-12 items-center gap-3 rounded-full px-4" role="search">
        <Search size={20} aria-hidden />
        <input ref={ref} type="search" value={term} onChange={(e) => setTerm(e.target.value)} aria-label="Search videos and creators" placeholder="Search videos and creators" enterKeyHint="search"
          className="min-h-11 flex-1 bg-transparent text-[16px] placeholder:text-white/60 focus:outline-none [&::-webkit-search-cancel-button]:hidden" />
        {term && <button type="button" aria-label="Clear search" onClick={() => setTerm('')} className="grid min-h-11 min-w-11 place-items-center"><X size={18} /></button>}
      </GlassCard>

      {!!result?.channels.length && term.trim() && (
        <section className="mt-6">
          <h2 className="mb-3 font-display text-[16px] font-bold">Creators</h2>
          <ul className="scrollbar-none -mx-4 flex gap-3 overflow-x-auto px-4 pb-1">
            {result.channels.slice(0, 10).map((c) => (
              <li key={c.handle}>
                <GlassCard className="flex w-28 flex-col items-center gap-2 p-3 text-center">
                  <Avatar name={c.name} url={c.avatarUrl} size={56} />
                  <span className="flex w-full items-center justify-center gap-1 truncate text-[13px] font-semibold">{c.name}{c.isVerified && <BadgeCheck size={14} aria-label="Verified" className="shrink-0" />}</span>
                  <span className="text-[12px] text-white/80">{count(c.followerCount ?? 0)} followers</span>
                </GlassCard>
              </li>
            ))}
          </ul>
        </section>
      )}

      <h2 className="mb-3 mt-6 font-display text-[16px] font-bold" aria-live="polite">
        {term.trim() ? (state === 'loading' ? 'Searching…' : state === 'error' ? 'Search did not work. Try again.' : grid.length ? 'Videos' : `Nothing found for "${term.trim()}"`) : 'New on Getplay'}
      </h2>
      <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-2">
        {grid.map((c, i) => <li key={c.id}><Tile clip={c} onOpen={() => onOpen(grid, i)} /></li>)}
      </ul>
    </div>
  );
});

/** Profile: who is signed in, or a way to sign in. */
export function Profile({ session, onSignIn, onSignOut }: { session: SessionState; onSignIn: () => void; onSignOut: () => void }) {
  if (session.status !== 'signed-in') {
    return (
      <Soon title={session.status === 'offline' ? 'Getplay is offline' : 'Your profile'} text={session.status === 'offline' ? 'The Getplay API cannot be reached, so you are seeing a demo. Start the API and reload.' : 'Sign in to like, save, tune in and comment. No password: we email you a code.'}>
        {session.status === 'signed-out' && <button type="button" onClick={onSignIn} className="mt-5 min-h-12 w-full rounded-full bg-lime font-semibold text-base shadow-[0_0_24px_rgba(198,255,61,0.35)]">Sign in</button>}
      </Soon>
    );
  }
  const { account } = session;
  const name = account.channel?.name ?? account.profile?.displayName ?? account.user.email.split('@')[0];
  return (
    <div className="scrollbar-none h-full overflow-y-auto px-4 pb-32 pt-[max(1.5rem,env(safe-area-inset-top))] lg:pb-6">
      <GlassCard className="flex flex-col items-center overflow-hidden p-6 pt-0 text-center">
        {/* An Imigongo wall as the banner, as on a Freeme Space without its own picture. */}
        <div aria-hidden className="imigongo-wall -mx-6 h-24 w-[calc(100%+3rem)] opacity-80" />
        <Avatar name={name} url={account.channel?.avatarUrl ?? account.profile?.avatarUrl ?? null} size={88} className="-mt-11 border-[3px] border-kaolin shadow-lg" />
        <h2 className="mt-4 font-display text-[22px] font-bold">{name}</h2>
        <p className="mt-1 text-[14px] text-white/85">{account.channel ? `@${account.channel.handle}` : account.user.email}</p>
        {account.channel && <p className="mt-3 text-[14px]"><span className="font-semibold">{count(account.channel.followerCount ?? 0)}</span> <span className="text-white/80">tuned in</span></p>}
        {!account.channel && <p className="mt-4 text-[14px] text-white/85">Create your Space on Getplay to post videos.</p>}
        <button type="button" onClick={onSignOut} className="glass glass-interactive mt-6 flex min-h-11 items-center gap-2 rounded-full px-5 font-semibold"><LogOut size={18} aria-hidden /> Sign out</button>
      </GlassCard>
    </div>
  );
}

/** A screen that is not built yet says so plainly. */
export function Soon({ title, text, children }: { title: string; text: string; children?: ReactNode }) {
  return (
    <div className="grid h-full place-items-center p-6 pb-32 lg:pb-6">
      <GlassCard className="max-w-sm p-8 text-center">
        <h2 className="font-display text-[20px] font-bold">{title}</h2>
        <div aria-hidden className="zigzag mx-auto mt-3 w-24" />
        <p className="mt-3 text-[15px] leading-relaxed text-white/85">{text}</p>
        {children}
      </GlassCard>
    </div>
  );
}
