import { motion } from 'framer-motion';
import { Radio, Search } from 'lucide-react';
import { GlassButton, GlassCard } from './GlassCard';

export type FeedTab = 'following' | 'foryou';
const TABS: Array<{ id: FeedTab; label: string }> = [{ id: 'following', label: 'Following' }, { id: 'foryou', label: 'For You' }];

/** Floats above the video with space on every side: LIVE chip, the two feed tabs, and search. */
export function TopBar({ tab, onTab, onSearch }: { tab: FeedTab; onTab: (t: FeedTab) => void; onSearch: () => void }) {
  return (
    <div className="pointer-events-none absolute inset-x-4 top-4 z-20 flex items-center justify-between gap-2 pt-[env(safe-area-inset-top)]">
      <GlassCard interactive className="pointer-events-auto flex min-h-11 items-center gap-2 rounded-full px-3.5 text-[13px] font-semibold tracking-wide">
        <span className="gp-live-dot h-2 w-2 rounded-full bg-pink shadow-[0_0_10px_var(--gp-pink)]" />
        <Radio size={16} strokeWidth={2} aria-hidden />
        LIVE
      </GlassCard>

      <GlassCard className="pointer-events-auto flex min-h-11 items-center rounded-full p-1" role="tablist" aria-label="Feed">
        {TABS.map((t) => {
          const on = tab === t.id;
          return (
            <button key={t.id} type="button" role="tab" aria-selected={on} onClick={() => onTab(t.id)}
              className={`relative min-h-11 rounded-full px-3.5 text-[14px] font-semibold transition-colors sm:px-5 ${on ? 'text-white' : 'text-white/75 hover:text-white'}`}>
              {t.label}
              {on && <motion.span layoutId="tab-underline" className="absolute inset-x-4 bottom-1.5 h-[3px] rounded-full bg-lime shadow-[0_0_10px_var(--gp-lime)]" transition={{ type: 'spring', stiffness: 500, damping: 34 }} />}
            </button>
          );
        })}
      </GlassCard>

      <GlassButton label="Search" onClick={onSearch} className="pointer-events-auto rounded-full"><Search size={20} strokeWidth={2} /></GlassButton>
    </div>
  );
}
