import { AnimatePresence, motion } from 'framer-motion';
import { BadgeCheck, Bookmark, Check, Heart, MessageCircle, Plus, Share2 } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import type { Clip } from '../data';
import type { Live } from '../hooks';
import { count } from '../lib';
import { GlassButton } from './GlassCard';

function Action({ label, text, on, onClick, icon, tint, busy }: { label: string; text: string; on?: boolean; onClick: () => void; icon: ReactNode; tint: string; busy?: boolean }) {
  return (
    <div className="flex flex-col items-center gap-1.5">
      <GlassButton label={label} aria-pressed={on} aria-busy={busy || undefined} onClick={onClick} className="h-12 w-12 rounded-full" style={on ? { color: tint, borderColor: tint, boxShadow: `0 0 22px color-mix(in srgb, ${tint} 45%, transparent)` } : undefined}>
        <motion.span key={String(on)} initial={{ scale: 0.6 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 600, damping: 14 }} className="grid place-items-center">
          {icon}
        </motion.span>
      </GlassButton>
      <span className="min-h-4 text-[12px] font-semibold tabular-nums text-shadow" aria-hidden>{text}</span>
    </div>
  );
}

/** A picture that falls back to the first letter on a brand gradient (never a broken image). */
export function Avatar({ name, url, size = 48, palette, className = '' }: { name: string; url: string | null; size?: number; palette?: [string, string, string]; className?: string }) {
  const [broken, setBroken] = useState(false);
  const [a, , c] = palette ?? ['#ff3d81', '', '#3d5bff'];
  return url && !broken
    ? <img src={url} alt="" width={size} height={size} onError={() => setBroken(true)} className={`shrink-0 rounded-full object-cover ${className}`} style={{ width: size, height: size }} />
    : <span aria-hidden className={`grid shrink-0 place-items-center rounded-full font-display font-bold uppercase ${className}`} style={{ width: size, height: size, fontSize: size / 3, background: `linear-gradient(135deg, ${a}, ${c})` }}>{name.charAt(0)}</span>;
}

/** Creator picture with a follow badge, then Like, Comment, Save and Share. Counts come from the API (or the demo). */
export function ActionRail({ clip, live, onLike, onComment, onSave, onShare, onFollow, isOwner }: {
  clip: Clip; live: Live; onLike: () => void; onComment: () => void; onSave: () => void; onShare: () => void; onFollow: () => void; isOwner?: boolean;
}) {
  const liked = live.reaction === 'like';
  const name = clip.channel.name;
  return (
    <div className="absolute bottom-[132px] right-3 z-10 flex flex-col items-center gap-4 lg:bottom-6" onClick={(e) => e.stopPropagation()}>
      <div className="relative mb-2">
        <Avatar name={name} url={clip.channel.avatarUrl} palette={clip.palette} className="border-2 border-white/80 shadow-lg" />
        {!isOwner && (
          <motion.button type="button" aria-label={live.following ? `Unfollow ${name}` : `Follow ${name}`} aria-pressed={live.following} onClick={onFollow}
            className={`absolute -bottom-3 left-1/2 grid h-6 w-6 -translate-x-1/2 place-items-center rounded-full text-base shadow-[0_0_14px_rgba(198,255,61,0.55)] before:absolute before:-inset-2.5 before:content-[''] ${live.following ? 'bg-white' : 'bg-lime'}`}
            whileTap={{ scale: 0.85 }} whileHover={{ scale: 1.12 }} transition={{ type: 'spring', stiffness: 500, damping: 18 }}>
            <AnimatePresence mode="wait" initial={false}>
              <motion.span key={String(live.following)} initial={{ rotate: -90, opacity: 0 }} animate={{ rotate: 0, opacity: 1 }} exit={{ rotate: 90, opacity: 0 }} transition={{ duration: 0.16 }}>
                {live.following ? <Check size={14} strokeWidth={3} /> : <Plus size={14} strokeWidth={3} />}
              </motion.span>
            </AnimatePresence>
          </motion.button>
        )}
      </div>
      <Action label={`${liked ? 'Unlike' : 'Like'}${live.loaded ? `, ${count(live.likes)} likes` : ''}`} text={live.loaded ? count(live.likes) : '…'} on={liked} onClick={onLike} tint="var(--gp-pink)" icon={<Heart size={22} strokeWidth={2} fill={liked ? 'currentColor' : 'none'} />} />
      <Action label={!live.commentsOpen ? 'Comments are off' : live.loaded ? `Comments, ${count(live.comments)}` : 'Comments'} text={!live.loaded ? '…' : live.commentsOpen ? count(live.comments) : 'Off'} onClick={onComment} tint="var(--gp-lime)" icon={<MessageCircle size={22} strokeWidth={2} />} />
      <Action label={live.saved ? 'Remove from Kept' : 'Save to Kept'} text={live.saved ? 'Saved' : 'Save'} on={live.saved} onClick={onSave} tint="var(--gp-lime)" icon={<Bookmark size={22} strokeWidth={2} fill={live.saved ? 'currentColor' : 'none'} />} />
      <Action label="Share" text="Share" onClick={onShare} tint="var(--gp-blue)" icon={<Share2 size={22} strokeWidth={2} />} />
    </div>
  );
}

export function Verified({ badge }: { badge: Clip['channel']['badge'] }) {
  if (!badge) return null;
  return <BadgeCheck size={16} className={badge === 'premium' ? 'text-lime' : 'text-white'} aria-label={badge === 'premium' ? 'Premium creator' : 'Verified'} />;
}
