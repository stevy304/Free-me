import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError, type Account, type Reaction } from './api';
import { DEMO_CLIPS, toClip, type Clip } from './data';

// ---- Session ------------------------------------------------------------------------------------------------------

export type SessionState = { status: 'loading' } | { status: 'signed-out' } | { status: 'signed-in'; account: Account } | { status: 'offline' };

/** Who is signed in. `offline` when the API cannot be reached (the app then runs as a labelled demo). */
export function useSession() {
  const [state, setState] = useState<SessionState>({ status: 'loading' });
  const refresh = useCallback(async () => {
    try {
      const account = await api.me();
      setState(account ? { status: 'signed-in', account } : { status: 'signed-out' });
    } catch (e) {
      setState(e instanceof ApiError && e.offline ? { status: 'offline' } : { status: 'signed-out' });
    }
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);
  const signOut = useCallback(async () => { await api.logout().catch(() => undefined); setState({ status: 'signed-out' }); }, []);
  return { session: state, refresh, signOut };
}

// ---- Feeds --------------------------------------------------------------------------------------------------------

export type FeedKind = 'foryou' | 'following';
export interface Feed { clips: Clip[]; loading: boolean; error: string | null; done: boolean; demo: boolean; more: () => void; retry: () => void }

/** A feed, a page at a time. With no API behind /api, For You falls back to the labelled demo clips. */
export function useFeed(kind: FeedKind, session: SessionState, first?: string): Feed {
  const [clips, setClips] = useState<Clip[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [demo, setDemo] = useState(false);
  const busy = useRef(false);
  const generation = useRef(0);

  const load = useCallback(async (from: string | null, gen: number) => {
    if (busy.current) return;
    busy.current = true; setLoading(true); setError(null);
    try {
      const page = kind === 'following' ? await api.following(from) : await api.moments(from, from ? undefined : first);
      if (gen !== generation.current) return;
      // Following lists every kind of video; this app is vertical, so only Moments are kept.
      const fresh = page.videos.filter((v) => v.isShort && v.playbackUrl).map(toClip);
      setClips((c) => { const seen = new Set(c.map((x) => x.id)); return [...c, ...fresh.filter((x) => !seen.has(x.id))]; });
      setCursor(page.nextCursor); setDone(!page.nextCursor);
    } catch (e) {
      if (gen !== generation.current) return;
      if (e instanceof ApiError && e.offline && kind === 'foryou' && !from) { setClips(DEMO_CLIPS); setDemo(true); setDone(true); }
      else setError(e instanceof Error ? e.message : 'The videos could not be loaded.');
    } finally {
      busy.current = false;
      if (gen === generation.current) setLoading(false);
    }
  }, [kind, first]);

  const signedIn = session.status === 'signed-in';
  const ready = session.status !== 'loading';
  useEffect(() => {
    const gen = ++generation.current;
    busy.current = false;
    setClips([]); setCursor(null); setDone(false); setDemo(false); setError(null);
    if (!ready) return;
    if (kind === 'following' && !signedIn) { setDone(true); return; }
    void load(null, gen);
  }, [kind, signedIn, ready, load]);

  const more = useCallback(() => { if (!done && !error && cursor) void load(cursor, generation.current); }, [done, error, cursor, load]);
  const retry = useCallback(() => { void load(cursor, generation.current); }, [cursor, load]);
  return { clips, loading, error, done, demo, more, retry };
}

// ---- What each video shows on its rail ----------------------------------------------------------------------------

export interface Live { likes: number; comments: number; reaction: Reaction; saved: boolean; following: boolean; commentsOpen: boolean; loaded: boolean }
const blank = (c: Clip): Live => ({ likes: c.demo?.likes ?? 0, comments: c.demo?.comments ?? 0, reaction: 'none', saved: false, following: false, commentsOpen: true, loaded: !!c.demo });

/**
 * Counts and the viewer's own state per video, read when a video first comes on screen. Every action shows at once
 * and is then confirmed (or undone) by the API; one action per kind runs at a time, so counts stay exact.
 */
/** What a signed-out viewer tried to do: finished for them right after they sign in. */
export interface Intent { kind: 'react' | 'save' | 'follow'; clip: Clip }

export function useLive(signedIn: boolean, needSignIn: (why: string, intent?: Intent) => void, say: (text: string) => void) {
  const [live, setLive] = useState<Record<string, Live>>({});
  const asked = useRef(new Set<string>());
  const running = useRef(new Set<string>());

  // Signing in or out changes the viewer's own state: read it again.
  useEffect(() => { asked.current.clear(); setLive((l) => Object.fromEntries(Object.entries(l).map(([k, v]) => [k, { ...v, loaded: false }]))); }, [signedIn]);

  const get = useCallback((c: Clip): Live => live[c.id] ?? blank(c), [live]);
  const patch = (id: string, c: Clip, p: Partial<Live>) => setLive((l) => ({ ...l, [id]: { ...(l[id] ?? blank(c)), ...p } }));

  const load = useCallback((c: Clip) => {
    if (c.demo || asked.current.has(c.id)) return;
    asked.current.add(c.id);
    api.video(c.id).then((d) => setLive((l) => ({ ...l, [c.id]: {
      likes: d.video.likeCount, comments: d.video.commentCount, reaction: d.viewer.reaction, saved: d.viewer.saved,
      following: d.viewer.following, commentsOpen: d.video.commentsOpen, loaded: true,
    } }))).catch(() => asked.current.delete(c.id));
  }, []);

  /** Runs one action: guards sign-in and repeats, shows the result at once, and puts it back if the API refuses. */
  const act = async (c: Clip, kind: string, why: string, optimistic: Partial<Live>, call: () => Promise<Partial<Live> | void>) => {
    if (c.demo) { patch(c.id, c, optimistic); return; }
    if (!signedIn) { needSignIn(why, { kind: kind as Intent['kind'], clip: c }); return; }
    const key = `${kind}:${c.id}`;
    if (running.current.has(key)) return;
    running.current.add(key);
    const before = get(c);
    patch(c.id, c, optimistic);
    try { const confirmed = await call(); if (confirmed) patch(c.id, c, confirmed); }
    catch (e) { patch(c.id, c, before); say(e instanceof Error ? e.message : 'That did not work.'); }
    finally { running.current.delete(key); }
  };

  const like = (c: Clip, at?: number) => {
    const cur = get(c);
    const next: Reaction = cur.reaction === 'like' ? 'none' : 'like';
    const likes = cur.likes + (next === 'like' ? 1 : 0) - (cur.reaction === 'like' ? 1 : 0);
    return act(c, 'react', 'Sign in to like videos', { reaction: next, likes }, async () => ({ likes: (await api.react(c.id, next, at)).likeCount }));
  };
  const save = (c: Clip) => {
    const on = !get(c).saved;
    return act(c, 'save', 'Sign in to save videos', { saved: on }, async () => { await api.save(c.id, on); say(on ? 'Saved to Kept' : 'Removed from Kept'); });
  };
  /** Following is per creator: every loaded video of theirs changes with it. */
  const follow = (c: Clip, all: Clip[]) => {
    const on = !get(c).following;
    const theirs = all.filter((x) => x.channel.handle === c.channel.handle && x.id !== c.id);
    const spread = (following: boolean) => setLive((l) => {
      const out = { ...l };
      for (const x of theirs) out[x.id] = { ...(l[x.id] ?? blank(x)), following };
      return out;
    });
    return act(c, 'follow', 'Sign in to tune in to creators', { following: on }, async () => {
      spread(on);
      try {
        const r = await api.follow(c.channel.handle, on);
        spread(r.following);
        say(r.following ? `Tuned in to @${c.channel.handle}` : `No longer tuned in to @${c.channel.handle}`);
        return { following: r.following };
      } catch (e) { spread(!on); throw e; }
    });
  };
  /**
   * Finishes what was asked before signing in, from the account's real state: a video already liked, saved or a
   * creator already followed is left as it is (never undone by the replay).
   */
  const resume = async ({ kind, clip: c }: Intent) => {
    try {
      const d = await api.video(c.id);
      const base: Live = { likes: d.video.likeCount, comments: d.video.commentCount, reaction: d.viewer.reaction, saved: d.viewer.saved, following: d.viewer.following, commentsOpen: d.video.commentsOpen, loaded: true };
      asked.current.add(c.id);
      setLive((l) => ({ ...l, [c.id]: base }));
      if (kind === 'react' && base.reaction !== 'like') {
        setLive((l) => ({ ...l, [c.id]: { ...base, reaction: 'like', likes: base.likes + 1 } }));
        const r = await api.react(c.id, 'like');
        setLive((l) => ({ ...l, [c.id]: { ...base, reaction: 'like', likes: r.likeCount } }));
      } else if (kind === 'save' && !base.saved) {
        await api.save(c.id, true); setLive((l) => ({ ...l, [c.id]: { ...base, saved: true } })); say('Saved to Kept');
      } else if (kind === 'follow' && !base.following) {
        const r = await api.follow(c.channel.handle, true); setLive((l) => ({ ...l, [c.id]: { ...base, following: r.following } })); say(`Tuned in to @${c.channel.handle}`);
      }
    } catch (e) { say(e instanceof Error ? e.message : 'That did not work.'); }
  };

  const commented = (c: Clip, delta: number) => patch(c.id, c, { comments: Math.max(0, get(c).comments + delta) });

  return { get, load, like, save, follow, commented, resume };
}
