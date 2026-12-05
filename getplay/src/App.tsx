import { useCallback, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import { CLIPS, type Comment } from './data';
import { useMedia } from './lib';
import { BottomNav } from './components/BottomNav';
import { CommentsPanel } from './components/CommentsPanel';
import { Feed } from './components/Feed';
import { GlassCard } from './components/GlassCard';
import { MeshBackground } from './components/MeshBackground';
import { Explore, Soon } from './components/Screens';
import { Sidebar } from './components/Sidebar';
import { TopBar, type FeedTab } from './components/TopBar';
import type { RailState } from './components/ActionRail';
import type { Screen } from './components/nav';

const fresh = (): Record<string, RailState> => Object.fromEntries(CLIPS.map((c) => [c.id, { liked: false, saved: false, followed: false }]));

export function App() {
  const [screen, setScreen] = useState<Screen>('home');
  const [tab, setTab] = useState<FeedTab>('foryou');
  const [active, setActive] = useState(0);
  const [opened, setOpened] = useState(0);
  const [states, setStates] = useState(fresh);
  const [extra, setExtra] = useState<Record<string, Comment[]>>({});
  const [sheet, setSheet] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const timer = useRef<number>(0);
  const search = useRef<HTMLInputElement>(null);
  const wide = useMedia('(min-width: 1280px)');

  const say = useCallback((text: string) => { setToast(text); window.clearTimeout(timer.current); timer.current = window.setTimeout(() => setToast(null), 2200); }, []);
  const flip = (id: string, key: keyof RailState) => setStates((s) => ({ ...s, [id]: { ...s[id], [key]: !s[id][key] } }));

  const clips = tab === 'following' ? CLIPS.filter((c) => states[c.id].followed) : CLIPS;
  const clip = clips[Math.min(active, clips.length - 1)];

  const share = async (id: string) => {
    const c = CLIPS.find((x) => x.id === id)!;
    try {
      if (navigator.share) await navigator.share({ title: `@${c.handle} on Getplay`, url: location.href });
      else { await navigator.clipboard.writeText(location.href); say('Link copied'); }
    } catch { /* the person closed the share sheet */ }
  };
  const go = (s: Screen) => { setScreen(s); setSheet(false); };
  const changeTab = (t: FeedTab) => { setTab(t); setActive(0); setOpened(0); };
  const openSearch = () => { go('explore'); window.setTimeout(() => search.current?.focus(), 60); };
  const openClip = (i: number) => { setTab('foryou'); setActive(i); setOpened(i); go('home'); };
  const addComment = (c: Comment) => clip && setExtra((e) => ({ ...e, [clip.id]: [c, ...(e[clip.id] ?? [])] }));

  return (
    <MotionConfig reducedMotion="user">
      <MeshBackground />
      <div className="mx-auto flex h-dvh items-center justify-center gap-6 lg:p-4">
        <Sidebar screen={screen} onScreen={go} onCreate={() => say('Uploading is not connected yet')} />

        <main className="relative h-dvh w-full overflow-hidden lg:h-[calc(100dvh-2rem)] lg:w-[calc((100dvh-2rem)*9/16)] lg:rounded-[32px] lg:border lg:border-white/20 lg:shadow-[0_24px_80px_rgba(0,0,0,0.5)]">
          {screen === 'home' && (
            <>
              {clips.length ? (
                <Feed key={tab} clips={clips} initial={opened} active={active} onActive={setActive} states={states}
                  onLike={(id) => flip(id, 'liked')} onSave={(id) => flip(id, 'saved')} onFollow={(id) => flip(id, 'followed')}
                  onComment={() => (wide ? undefined : setSheet(true))} onShare={share} />
              ) : (
                <Soon title="Nobody here yet" text="Follow a creator with the + on their picture in For You, and their videos will show up here." />
              )}
              <TopBar tab={tab} onTab={changeTab} onSearch={openSearch} />
            </>
          )}
          {screen === 'explore' && <Explore ref={search} onOpen={openClip} />}
          {screen === 'inbox' && <Soon title="Inbox" text="Messages and activity from the people you follow will land here." />}
          {screen === 'profile' && <Soon title="Your profile" text="Your videos, your followers and your saved clips will live here." />}

          <BottomNav screen={screen} onScreen={go} onCreate={() => say('Uploading is not connected yet')} progressKey={active} showProgress={screen === 'home' && clips.length > 0} />

          <AnimatePresence>
            {sheet && !wide && clip && (
              <>
                <motion.button type="button" aria-label="Close comments" className="absolute inset-0 z-30 bg-black/40" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setSheet(false)} />
                <motion.div role="dialog" aria-label="Comments" className="glass absolute inset-x-2 bottom-2 z-40 h-[68%] overflow-hidden rounded-[28px]"
                  initial={{ y: '105%' }} animate={{ y: 0 }} exit={{ y: '105%' }} transition={{ type: 'spring', stiffness: 380, damping: 36 }}>
                  <CommentsPanel clip={clip} extra={extra[clip.id] ?? []} onAdd={addComment} onClose={() => setSheet(false)} />
                </motion.div>
              </>
            )}
          </AnimatePresence>

          <AnimatePresence>
            {toast && (
              <motion.div key={toast} role="status" className="pointer-events-none absolute inset-x-0 top-20 z-40 flex justify-center px-4"
                initial={{ opacity: 0, y: -12, scale: 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -8 }} transition={{ type: 'spring', stiffness: 500, damping: 30 }}>
                <GlassCard className="rounded-full px-5 py-2.5 text-[14px] font-semibold">{toast}</GlassCard>
              </motion.div>
            )}
          </AnimatePresence>
        </main>

        {wide && screen === 'home' && clip && (
          <GlassCard className="h-[calc(100dvh-2rem)] w-[360px] shrink-0 overflow-hidden" role="complementary" aria-label="Comments">
            <CommentsPanel clip={clip} extra={extra[clip.id] ?? []} onAdd={addComment} />
          </GlassCard>
        )}
      </div>
    </MotionConfig>
  );
}
