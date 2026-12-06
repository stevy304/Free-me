import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Pin, Send, Trash2, X } from 'lucide-react';
import { api, type CommentItem } from '../api';
import type { Clip } from '../data';
import { ago, count } from '../lib';
import { Avatar, Verified } from './ActionRail';
import { GlassButton } from './GlassCard';

const DEMO: CommentItem[] = [
  ['mutesi_', 'The last second got me. Watched it four times.'], ['jean.paul', 'How did you get that light? Teach us!'],
  ['ineza.k', 'Sharing this with my whole family group.'], ['tech.with.eric', 'Part two please. Nobody explains it this simply.'],
].map(([handle, content], i) => ({
  id: `demo-c${i}`, parentId: null, content, deleted: false, isPinned: false, replyCount: 0, createdAt: new Date(Date.now() - (i + 1) * 3.6e6 * 2).toISOString(), editedAt: null,
  author: { name: handle, handle, avatarUrl: null, isCreator: false, isVerified: false, badge: null }, can: { edit: false, delete: false, pin: false },
}));

/** The conversation under a video: a glass side panel on wide screens, a sheet over the video on phones. */
export function CommentsPanel({ clip, total, signedIn, onNeedSignIn, onCount, onClose }: {
  clip: Clip; total: number; signedIn: boolean; onNeedSignIn: (why: string) => void; onCount: (delta: number) => void; onClose?: () => void;
}) {
  const [items, setItems] = useState<CommentItem[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'closed' | 'error'>('loading');
  const [closedReason, setClosedReason] = useState('');
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  const generation = useRef(0);

  const load = useCallback(async (from: string | null) => {
    if (clip.demo) { setItems(DEMO); setState('ready'); return; }
    const gen = generation.current;
    if (from) setMore(true); else setState('loading');
    try {
      const page = await api.comments(clip.id, from);
      if (gen !== generation.current) return;
      if (!page.open) { setState('closed'); setClosedReason(page.closedReason ?? 'Comments are turned off.'); return; }
      setItems((x) => (from ? [...x, ...page.comments.filter((c) => !x.some((y) => y.id === c.id))] : page.comments));
      setCursor(page.nextCursor); setState('ready');
    } catch { if (gen === generation.current && !from) setState('error'); }
    finally { if (gen === generation.current) setMore(false); }
  }, [clip.id, clip.demo]);

  useEffect(() => { generation.current++; setItems([]); setCursor(null); setText(''); setProblem(null); void load(null); }, [load]);

  const send = async (e: FormEvent) => {
    e.preventDefault();
    const t = text.trim();
    if (!t || sending) return;
    if (clip.demo) { setItems((x) => [{ ...DEMO[0], id: `mine-${Date.now()}`, content: t, createdAt: new Date().toISOString(), author: { ...DEMO[0].author!, name: 'you', handle: 'you' } }, ...x]); onCount(1); setText(''); return; }
    if (!signedIn) { onNeedSignIn('Sign in to comment'); return; }
    setSending(true); setProblem(null);
    try { const { comment } = await api.postComment(clip.id, t); setItems((x) => [comment, ...x]); onCount(1); setText(''); }
    catch (err) { setProblem(err instanceof Error ? err.message : 'Your comment was not posted.'); }
    finally { setSending(false); }
  };

  const remove = async (c: CommentItem) => {
    const before = items;
    setItems((x) => x.filter((y) => y.id !== c.id)); onCount(-1);
    try { await api.deleteComment(c.id); } catch (err) { setItems(before); onCount(1); setProblem(err instanceof Error ? err.message : 'The comment was not deleted.'); }
  };

  const onScroll = (e: React.UIEvent<HTMLUListElement>) => {
    const el = e.currentTarget;
    if (cursor && !more && el.scrollTop + el.clientHeight > el.scrollHeight - 200) void load(cursor);
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex items-center justify-between px-5 pb-3 pt-5">
        <h2 className="font-display text-[16px] font-bold">{state === 'closed' ? 'Comments' : `${count(total)} ${total === 1 ? 'comment' : 'comments'}`}</h2>
        {onClose && <GlassButton label="Close comments" onClick={onClose} className="rounded-full"><X size={20} /></GlassButton>}
      </header>

      {state === 'loading' && (
        <ul className="flex-1 space-y-5 px-5" aria-busy="true" aria-label="Loading comments">
          {[0, 1, 2, 3].map((i) => (
            <li key={i} className="flex gap-3"><span className="gp-shimmer h-9 w-9 rounded-full" /><span className="flex-1 space-y-2"><span className="gp-shimmer block h-3 w-1/3 rounded-full" /><span className="gp-shimmer block h-3 w-4/5 rounded-full" /></span></li>
          ))}
        </ul>
      )}
      {state === 'error' && <div className="grid flex-1 place-items-center p-6 text-center"><div><p className="font-semibold">Comments did not load.</p><button type="button" onClick={() => void load(null)} className="mt-3 min-h-11 font-semibold text-lime">Try again</button></div></div>}
      {state === 'closed' && <p className="grid flex-1 place-items-center p-6 text-center text-white/85">{closedReason}</p>}
      {state === 'ready' && (
        <ul className="scrollbar-none flex-1 space-y-4 overflow-y-auto px-5 pb-4" onScroll={onScroll}>
          {!items.length && <li className="py-10 text-center text-white/85">No comments yet. Say something kind first.</li>}
          <AnimatePresence initial={false}>
            {items.map((c) => (
              <motion.li key={c.id} layout initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, x: 40 }} className="group flex gap-3">
                <Avatar name={c.author?.name ?? '?'} url={c.author?.avatarUrl ?? null} size={36} />
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-1.5 text-[13px] text-white/80">
                    <span className="font-semibold text-white">{c.author?.handle ? `@${c.author.handle}` : c.author?.name ?? 'Removed'}</span>
                    {c.author?.badge && <Verified badge={c.author.badge} />}
                    {c.author?.isCreator && <span className="rounded-full bg-lime px-2 py-px text-[11px] font-bold text-base">Creator</span>}
                    {c.isPinned && <span className="flex items-center gap-1 text-[12px] text-lime"><Pin size={12} aria-hidden />Pinned</span>}
                    <span aria-hidden>·</span><time dateTime={c.createdAt}>{ago(c.createdAt)}</time>
                  </p>
                  <p className="mt-0.5 whitespace-pre-line break-words text-[14px] leading-snug">{c.deleted ? <em className="text-white/70">This comment was removed.</em> : c.content}</p>
                  {c.replyCount > 0 && <p className="mt-1 text-[12px] font-semibold text-white/75">{count(c.replyCount)} {c.replyCount === 1 ? 'reply' : 'replies'}</p>}
                </div>
                {c.can.delete && (
                  <button type="button" aria-label="Delete comment" onClick={() => void remove(c)} className="grid min-h-11 min-w-11 place-items-center rounded-full text-white/70 hover:text-pink focus-visible:text-pink">
                    <Trash2 size={16} aria-hidden />
                  </button>
                )}
              </motion.li>
            ))}
          </AnimatePresence>
          {more && <li className="flex justify-center py-2"><span className="gp-spinner h-6 w-6 rounded-full border-2 border-white/25 border-t-lime" role="status" aria-label="Loading more comments" /></li>}
        </ul>
      )}

      {state !== 'closed' && (
        <form onSubmit={send} className="border-t border-white/15 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          {problem && <p role="alert" className="mb-2 px-2 text-[13px] font-semibold text-pink">{problem}</p>}
          <div className="flex items-center gap-2">
            <input value={text} onChange={(e) => setText(e.target.value)} maxLength={2000} placeholder={signedIn || clip.demo ? 'Add a comment' : 'Sign in to comment'} aria-label="Add a comment"
              onFocus={() => { if (!signedIn && !clip.demo) onNeedSignIn('Sign in to comment'); }}
              className="min-h-11 flex-1 rounded-full border border-white/20 bg-white/10 px-4 text-[15px] placeholder:text-white/60 focus:border-lime focus:outline-none" />
            <GlassButton label="Send comment" type="submit" disabled={sending || !text.trim()} className="rounded-full text-lime disabled:opacity-50"><Send size={20} /></GlassButton>
          </div>
        </form>
      )}
    </div>
  );
}
