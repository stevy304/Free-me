import { AnimatePresence, motion } from 'framer-motion';
import { Bookmark, Check, Heart, MessageCircle, Plus, Share2 } from 'lucide-react';
import type { ReactNode } from 'react';
import type { Clip } from '../data';
import { count } from '../lib';
import { GlassButton } from './GlassCard';

function Action({ label, n, on, onClick, icon, tint }: { label: string; n: number; on?: boolean; onClick: () => void; icon: ReactNode; tint: string }) {
  return (
    <div className="flex flex-col items-center gap-1.5">
      <GlassButton label={on === undefined ? label : `${label}${on ? ' (on)' : ''}`} aria-pressed={on} onClick={onClick} className="h-12 w-12 rounded-full" style={on ? { color: tint, borderColor: tint } : undefined}>
        <motion.span key={String(on)} initial={{ scale: 0.6 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 600, damping: 14 }} className="grid place-items-center">
          {icon}
        </motion.span>
      </GlassButton>
      <span className="text-[12px] font-semibold tabular-nums text-shadow" aria-hidden>{count(n)}</span>
    </div>
  );
}

export interface RailState { liked: boolean; saved: boolean; followed: boolean }

/** Creator avatar with a follow badge, then Like, Comment, Save and Share. */
export function ActionRail({ clip, state, onLike, onComment, onSave, onShare, onFollow }: {
  clip: Clip; state: RailState; onLike: () => void; onComment: () => void; onSave: () => void; onShare: () => void; onFollow: () => void;
}) {
  return (
    <div className="absolute bottom-[132px] right-3 z-10 flex flex-col items-center gap-4 lg:bottom-6">
      <div className="relative mb-2">
        <div className="grid h-12 w-12 place-items-center rounded-full border-2 border-white/80 font-display text-[16px] font-bold shadow-lg" style={{ background: `linear-gradient(135deg, ${clip.palette[0]}, ${clip.palette[2]})` }} aria-hidden>
          {clip.name.charAt(0)}
        </div>
        <motion.button type="button" aria-label={state.followed ? `Following ${clip.name}` : `Follow ${clip.name}`} aria-pressed={state.followed} onClick={onFollow}
          className="absolute -bottom-3 left-1/2 grid h-6 w-6 -translate-x-1/2 place-items-center rounded-full bg-lime text-base shadow-[0_0_14px_rgba(198,255,61,0.55)] before:absolute before:-inset-2.5 before:content-['']"
          whileTap={{ scale: 0.85 }} whileHover={{ scale: 1.12 }} transition={{ type: 'spring', stiffness: 500, damping: 18 }}>
          <AnimatePresence mode="wait" initial={false}>
            <motion.span key={String(state.followed)} initial={{ rotate: -90, opacity: 0 }} animate={{ rotate: 0, opacity: 1 }} exit={{ rotate: 90, opacity: 0 }} transition={{ duration: 0.16 }}>
              {state.followed ? <Check size={14} strokeWidth={3} /> : <Plus size={14} strokeWidth={3} />}
            </motion.span>
          </AnimatePresence>
        </motion.button>
      </div>
      <Action label="Like" n={clip.likes + (state.liked ? 1 : 0)} on={state.liked} onClick={onLike} tint="var(--gp-pink)" icon={<Heart size={22} strokeWidth={2} fill={state.liked ? 'currentColor' : 'none'} />} />
      <Action label="Comments" n={clip.comments} onClick={onComment} tint="var(--gp-lime)" icon={<MessageCircle size={22} strokeWidth={2} />} />
      <Action label="Save" n={clip.saves + (state.saved ? 1 : 0)} on={state.saved} onClick={onSave} tint="var(--gp-lime)" icon={<Bookmark size={22} strokeWidth={2} fill={state.saved ? 'currentColor' : 'none'} />} />
      <Action label="Share" n={clip.shares} onClick={onShare} tint="var(--gp-blue)" icon={<Share2 size={22} strokeWidth={2} />} />
    </div>
  );
}
