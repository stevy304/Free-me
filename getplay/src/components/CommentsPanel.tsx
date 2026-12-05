import { useState, type FormEvent } from 'react';
import { Heart, Send, X } from 'lucide-react';
import { SAMPLE_COMMENTS, type Clip, type Comment } from '../data';
import { count } from '../lib';
import { GlassButton } from './GlassCard';

/** The comments for the video on screen: a glass side panel on wide screens, a sheet over the video on phones. */
export function CommentsPanel({ clip, extra, onAdd, onClose }: { clip: Clip; extra: Comment[]; onAdd: (c: Comment) => void; onClose?: () => void }) {
  const [text, setText] = useState('');
  const list = [...extra, ...SAMPLE_COMMENTS];
  const send = (e: FormEvent) => {
    e.preventDefault();
    const t = text.trim();
    if (!t) return;
    onAdd({ id: `m${Date.now()}`, handle: 'you', text: t, likes: 0, ago: 'now' });
    setText('');
  };
  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex items-center justify-between px-5 pb-3 pt-5">
        <h2 className="font-display text-[16px] font-bold">{count(clip.comments + extra.length)} comments</h2>
        {onClose && <GlassButton label="Close comments" onClick={onClose} className="rounded-full"><X size={20} /></GlassButton>}
      </header>
      <ul className="scrollbar-none flex-1 space-y-4 overflow-y-auto px-5 pb-4">
        {list.map((c) => (
          <li key={c.id} className="flex gap-3">
            <span aria-hidden className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white/15 text-[13px] font-bold uppercase">{c.handle.charAt(0)}</span>
            <div className="min-w-0 flex-1">
              <p className="text-[13px] text-white/75">@{c.handle} · {c.ago}</p>
              <p className="text-[14px] leading-snug">{c.text}</p>
            </div>
            <span className="flex flex-col items-center text-[11px] text-white/75"><Heart size={16} aria-hidden />{count(c.likes)}</span>
          </li>
        ))}
      </ul>
      <form onSubmit={send} className="flex items-center gap-2 border-t border-white/15 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <input value={text} onChange={(e) => setText(e.target.value)} maxLength={300} placeholder="Add a comment" aria-label="Add a comment"
          className="min-h-11 flex-1 rounded-full border border-white/20 bg-white/10 px-4 text-[14px] placeholder:text-white/60" />
        <GlassButton label="Send comment" type="submit" className="rounded-full text-lime"><Send size={20} /></GlassButton>
      </form>
    </div>
  );
}
