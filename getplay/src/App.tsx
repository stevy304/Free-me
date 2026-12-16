import { useCallback, useEffect, useRef, useState } from 'react';
import type { From } from './playback-counts';
import { useSubtitlesOn } from './subtitles';
import { AnimatePresence, MotionConfig, motion, useMotionValue } from 'framer-motion';
import { ArrowLeft, Volume2, VolumeX } from 'lucide-react';
import type { VideoCard } from './api';
import { toClip, type Clip } from './data';
import { useFeed, useLive, useSession, type Intent } from './hooks';
import { useMedia, usePhone } from './lib';
import { BottomNav, ProgressLine } from './components/BottomNav';
import { CommentsPanel } from './components/CommentsPanel';
import { Feed } from './components/Feed';
import { GlassButton, GlassCard } from './components/GlassCard';
import { MeshBackground } from './components/MeshBackground';
import { Explore, Profile, Soon } from './components/Screens';
import { CreateMoment } from './components/CreateMoment';
import { Home } from './components/Home';
import { Watch } from './components/Watch';
import { Sidebar } from './components/Sidebar';
import { SignIn } from './components/SignIn';
import { TopBar, type FeedTab } from './components/TopBar';
import type { Place, Screen } from './components/nav';

/** A shared link (?v=<id>) opens Moments on that video. */
const linked = new URLSearchParams(location.search).get('v') ?? undefined;
const noop = () => undefined;

export function App() {
  const { session, refresh, signOut } = useSession();
  const signedIn = session.status === 'signed-in';
  const [screen, setScreen] = useState<Screen>(linked ? 'moments' : 'home');
  const [tab, setTab] = useState<FeedTab>('foryou');
  const feed = useFeed(tab, session, linked);
  // Moments opened from Home or Explore play as their own list, with a way back.
  const [picked, setPicked] = useState<{ clips: Clip[]; index: number; from: Screen } | null>(null);
  // A longer video being watched, and what plays after it.
  const [watching, setWatching] = useState<{ video: VideoCard; upNext: VideoCard[]; from: From } | null>(null);
  const [creating, setCreating] = useState(false);
  const clips = picked?.clips ?? feed.clips;
  const [active, setActive] = useState(0);
  const [muted, setMuted] = useState(true);
  const progress = useMotionValue(0);
  const [sheet, setSheet] = useState(false);
  const [signIn, setSignIn] = useState<{ reason: string | null } | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const timer = useRef<number>(0);
  const search = useRef<HTMLInputElement>(null);
  const wide = useMedia('(min-width: 1280px)');
  const phone = usePhone();

  const say = useCallback((text: string) => { setToast(text); window.clearTimeout(timer.current); timer.current = window.setTimeout(() => setToast(null), 2400); }, []);
  // What the viewer was doing when asked to sign in: done for them once they are in.
  const intent = useRef<Intent | null>(null);
  const needSignIn = useCallback((reason: string | null, then?: Intent) => { intent.current = then ?? null; setSheet(false); setSignIn({ reason }); }, []);
  const live = useLive(signedIn, needSignIn, say);

  const clip = clips.length ? clips[Math.min(active, clips.length - 1)] : undefined;
  // Counts for the video on screen and the next one, so a swipe shows them at once.
  useEffect(() => { if (clip) live.load(clip); const next = clips[active + 1]; if (next) live.load(next); }, [clip?.id, signedIn]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!clip) setSheet(false); }, [clip]);
  // Escape closes the comments sheet (the sign-in sheet closes itself).
  useEffect(() => {
    if (!sheet) return;
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setSheet(false); };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [sheet]);

  const share = async (c: Clip) => {
    const url = `${location.origin}${location.pathname}?v=${c.id}`;
    try {
      if (navigator.share) await navigator.share({ title: c.title, text: `@${c.channel.handle} on Getplay`, url });
      else { await navigator.clipboard.writeText(url); say('Link copied'); }
    } catch { /* the person closed the share sheet */ }
  };
  const go = (s: Screen) => { setScreen(s); setSheet(false); if (s !== 'moments') setPicked(null); };
  /** The bottom bar and sidebar: Home (videos), Moments (For You), and Following (Moments of the Spaces you tune in to). */
  const place: Place = screen === 'watch' ? 'home' : screen === 'moments' && picked ? picked.from : screen === 'moments' && tab === 'following' ? 'following' : screen;
  const goPlace = (p: Place) => {
    if (p === 'moments' || p === 'following') { go('moments'); setPicked(null); const t = p === 'moments' ? 'foryou' : 'following'; if (t !== tab) { setTab(t); setActive(0); } }
    else go(p);
  };
  const watch = (video: VideoCard, upNext: VideoCard[], from: From = { source: 'home', position: upNext.findIndex((x) => x.id === video.id) + 1 || undefined }) => { setWatching({ video, upNext, from }); live.load(toClip(video)); setScreen('watch'); };
  const changeTab = (t: FeedTab) => { setPicked(null); setTab(t); setActive(0); };
  const openSearch = () => { go('explore'); window.setTimeout(() => search.current?.focus(), 60); };
  const openPicked = (from: Screen) => (list: Clip[], index: number) => { setPicked({ clips: list, index, from }); setActive(index); setScreen('moments'); };
  const back = () => { const from = picked?.from ?? 'home'; setPicked(null); setActive(0); setScreen(from); };
  const comment = (c: Clip) => { if (!live.get(c).commentsOpen) { say('Comments are turned off for this video'); return; } if (!wide) setSheet(true); };
  const create = () => { setSheet(false); setCreating(true); };
  const signedInNow = async () => {
    setSignIn(null); await refresh(); say('You are signed in');
    const then = intent.current; intent.current = null;
    if (then) await live.resume(then);
  };

  // Where the Moments on screen come from: a link someone shared, a list picked in Home or Explore, or a feed.
  const feedSource: From['source'] = picked ? (picked.from === 'explore' ? 'explore' : 'home') : linked && active === 0 ? (document.referrer ? 'external' : 'direct') : tab === 'following' ? 'subscriptions' : 'moments';
  const [subtitles, toggleSubtitles] = useSubtitlesOn();
  const playing = screen === 'moments' && !!clip;
  const realProgress = clip?.playbackUrl ? progress : null;
  const lime = 'mt-5 min-h-12 w-full rounded-full bg-lime font-semibold text-base shadow-[0_0_24px_rgba(198,255,61,0.35)]';

  const moments = () => {
    if (tab === 'following' && !picked && session.status === 'signed-out') {
      return <Soon title="Tune in to Spaces" text="Sign in, tune in to creators with the + under their picture, and their videos land here."><button type="button" onClick={() => needSignIn('Sign in to see the Spaces you tune in to')} className={lime}>Sign in</button></Soon>;
    }
    if (!clips.length) {
      if (feed.loading || session.status === 'loading') return <div className="grid h-full place-items-center"><span className="gp-spinner h-12 w-12 rounded-full border-[3px] border-white/25 border-t-lime" role="status" aria-label="Loading videos" /></div>;
      if (feed.error) return <Soon title="Videos did not load" text={feed.error}><button type="button" onClick={feed.retry} className={lime}>Try again</button></Soon>;
      return tab === 'following'
        ? <Soon title="Nobody here yet" text="Tune in to creators with the + under their picture in Home, and their videos will show up here." />
        : <Soon title="No Moments yet" text="Be the first: tap the diamond and post a short vertical video." />;
    }
    return (
      <Feed key={picked ? `picked-${picked.clips[0]?.id}` : tab} source={feedSource} ads={!feed.demo} clips={clips} initial={picked?.index ?? 0} active={active} onActive={setActive} live={live.get}
        muted={muted} onMutedChange={setMuted} progress={progress}
        loading={picked ? false : feed.loading} error={picked ? null : feed.error} done={picked ? true : feed.done} onMore={picked ? noop : feed.more} onRetry={feed.retry}
        onLike={(c) => void live.like(c)} onDoubleTapLike={(c, at) => { if (live.get(c).reaction !== 'like') void live.like(c, at); }}
        onSave={(c) => void live.save(c)} onFollow={(c) => void live.follow(c, clips)} onComment={comment} onShare={(c) => void share(c)} />
    );
  };

  return (
    <MotionConfig reducedMotion="user">
      <MeshBackground />
      <div className="mx-auto flex h-dvh items-center justify-center gap-6 lg:p-4">
        <Sidebar place={place} onPlace={goPlace} onCreate={create} />

        <main className={`relative h-dvh w-full overflow-clip lg:h-[calc(100dvh-2rem)] ${screen === 'moments' ? 'lg:w-[calc((100dvh-2rem)*9/16)]' : 'lg:w-[min(880px,calc(100vw-300px))]'} lg:rounded-[32px] lg:border lg:border-white/20 lg:shadow-[0_24px_80px_rgba(0,0,0,0.5)]`}>
          {screen === 'home' && <Home demo={session.status === 'offline'} onWatch={watch} onMoment={openPicked('home')} onSearch={openSearch} />}
          {screen === 'watch' && watching && (
            <Watch video={watching.video} upNext={watching.upNext} live={live.get(toClip(watching.video))} signedIn={signedIn} from={watching.from}
              onBack={() => go('home')} onOpen={(v) => watch(v, [watching.video, ...watching.upNext].filter((x) => x.id !== v.id), { source: 'related', position: watching.upNext.findIndex((x) => x.id === v.id) + 1 || undefined })}
              onLike={(c) => void live.like(c)} onSave={(c) => void live.save(c)} onFollow={(c) => void live.follow(c, [])} onShare={(c) => void share(c)}
              onNeedSignIn={(why) => needSignIn(why)} onCommented={(c, d) => live.commented(c, d)} />
          )}
          {screen === 'moments' && (
            <>
              {moments()}
              {picked
                ? <div className="absolute left-4 top-4 z-20 pt-[env(safe-area-inset-top)]"><GlassButton label={picked.from === 'explore' ? 'Back to Explore' : 'Back to Home'} onClick={back} className="rounded-full"><ArrowLeft size={20} /></GlassButton></div>
                : <TopBar tab={tab} onTab={changeTab} onSearch={openSearch} />}
              {playing && clip?.playbackUrl && (
                phone
                  // Phones: the bare icon under search, over the video (as Freeme's Moments).
                  ? <button type="button" aria-label={muted ? 'Turn sound on' : 'Mute'} aria-pressed={!muted} onClick={() => setMuted(!muted)}
                      className="icon-shadow absolute right-2 top-[60px] z-20 mt-[env(safe-area-inset-top)] grid h-11 w-11 place-items-center text-white">
                      {muted ? <VolumeX size={22} /> : <Volume2 size={22} />}
                    </button>
                  : <div className="absolute right-4 top-[84px] z-20 pt-[env(safe-area-inset-top)]">
                      <GlassButton label={muted ? 'Turn sound on' : 'Mute'} aria-pressed={!muted} onClick={() => setMuted(!muted)} className="rounded-full">
                        {muted ? <VolumeX size={20} /> : <Volume2 size={20} />}
                      </GlassButton>
                    </div>
              )}
              {/* Subtitles on or off (under the sound button), for every video. */}
              {playing && clip?.playbackUrl && (
                <button type="button" aria-label="Subtitles" aria-pressed={subtitles} onClick={toggleSubtitles}
                  className={`absolute z-20 grid h-8 place-items-center rounded-md px-1.5 text-[12px] font-extrabold tracking-wide ${subtitles ? 'bg-white text-ink' : 'icon-shadow border border-white/70 text-white'} ${phone ? 'right-3.5 top-[112px] mt-[env(safe-area-inset-top)]' : 'right-[22px] top-[140px] mt-[env(safe-area-inset-top)]'}`}>
                  CC
                </button>
              )}
              {feed.demo && !picked && (
                <div className="pointer-events-none absolute inset-x-0 top-[84px] z-20 flex justify-center pt-[env(safe-area-inset-top)]">
                  <GlassCard className="rounded-full px-3.5 py-1.5 text-[12px] font-semibold" role="status">Demo · the Getplay API is not reachable</GlassCard>
                </div>
              )}
              {playing && <ProgressLine progress={realProgress} progressKey={clip!.id} className="absolute inset-x-6 bottom-3 z-20 hidden lg:block" />}
            </>
          )}
          {screen === 'explore' && <Explore ref={search} demo={session.status === 'offline'} onOpen={openPicked('explore')} />}
          {screen === 'inbox' && (signedIn
            ? <Soon title="Inbox" text="Messages and activity from the people you follow will land here." />
            : <Soon title="Inbox" text="Sign in to see messages and activity."><button type="button" onClick={() => needSignIn('Sign in to see your inbox')} className={lime}>Sign in</button></Soon>)}
          {screen === 'profile' && <Profile session={session} onSignIn={() => needSignIn(null)} onSignOut={() => { void signOut(); say('Signed out'); }} />}

          <BottomNav place={place} onPlace={goPlace} onCreate={create} progress={realProgress} progressKey={clip?.id ?? ''} showProgress={playing} />

          <AnimatePresence>
            {sheet && !wide && clip && (
              <>
                <motion.button type="button" aria-label="Close comments" className="absolute inset-0 z-30 bg-black/40" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setSheet(false)} />
                <motion.div role="dialog" aria-modal="true" aria-label="Comments" className="glass glass-reading absolute inset-x-2 bottom-2 z-40 flex h-[68%] flex-col overflow-hidden rounded-[28px]"
                  initial={{ y: '105%' }} animate={{ y: 0 }} exit={{ y: '105%' }} transition={{ type: 'spring', stiffness: 380, damping: 36 }}
                  drag="y" dragConstraints={{ top: 0, bottom: 0 }} dragElastic={{ top: 0, bottom: 0.6 }} onDragEnd={(_e, info) => { if (info.offset.y > 120 || info.velocity.y > 600) setSheet(false); }}>
                  <div aria-hidden className="mx-auto mt-2 h-1 w-10 shrink-0 rounded-full bg-white/40" />
                  <div className="min-h-0 flex-1">
                    <CommentsPanel clip={clip} total={live.get(clip).comments} signedIn={signedIn} onNeedSignIn={needSignIn} onCount={(d) => live.commented(clip, d)} onClose={() => setSheet(false)} />
                  </div>
                </motion.div>
              </>
            )}
          </AnimatePresence>

          <AnimatePresence>
            {creating && !signIn && (
              <>
                <motion.button type="button" aria-label="Close" className="absolute inset-0 z-40 bg-black/50" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setCreating(false)} />
                <CreateMoment session={session} onNeedSignIn={() => needSignIn('Sign in to post a Moment')} onSpaceCreated={refresh} onClose={() => setCreating(false)} onPosted={() => say('Moment posted')} />
              </>
            )}
          </AnimatePresence>

          <AnimatePresence>
            {signIn && (
              <>
                <motion.button type="button" aria-label="Close sign in" className="absolute inset-0 z-40 bg-black/50" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => { intent.current = null; setSignIn(null); }} />
                <SignIn reason={signIn.reason} onDone={() => void signedInNow()} onClose={() => { intent.current = null; setSignIn(null); }} />
              </>
            )}
          </AnimatePresence>

          <AnimatePresence>
            {toast && (
              <motion.div key={toast} role="status" aria-live="polite" className="pointer-events-none absolute inset-x-0 top-20 z-[60] flex justify-center px-4"
                initial={{ opacity: 0, y: -12, scale: 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -8 }} transition={{ type: 'spring', stiffness: 500, damping: 30 }}>
                <GlassCard className="max-w-sm rounded-full px-5 py-2.5 text-center text-[14px] font-semibold">{toast}</GlassCard>
              </motion.div>
            )}
          </AnimatePresence>
        </main>

        {wide && screen === 'moments' && clip && (
          <GlassCard className="h-[calc(100dvh-2rem)] w-[360px] shrink-0 overflow-hidden" role="complementary" aria-label="Comments">
            <CommentsPanel clip={clip} total={live.get(clip).comments} signedIn={signedIn} onNeedSignIn={needSignIn} onCount={(d) => live.commented(clip, d)} />
          </GlassCard>
        )}
      </div>
    </MotionConfig>
  );
}
