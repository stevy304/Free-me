import { motion } from 'framer-motion';
import { Radio, Search } from 'lucide-react';
import { GlassButton, GlassCard } from './GlassCard';
import { usePhone } from '../lib';

export type FeedTab = 'following' | 'foryou';
const TABS: Array<{ id: FeedTab; label: string }> = [{ id: 'following', label: 'Following' }, { id: 'foryou', label: 'For You' }];

/** Floats above the video with space on every side: LIVE chip, the two feed tabs, and search. */
export function TopBar({ tab, onTab, onSearch }: { tab: FeedTab; onTab: (t: FeedTab) => void; onSearch: () => void }) {
  const phone = usePhone();
  const tabs = TABS.map((t) => {
    const on = tab === t.id;
    return (
      <button key={t.id} type="button" role="tab" aria-selected={on} onClick={() => onTab(t.id)}
        className={`relative min-h-11 rounded-full px-3.5 font-semibold transition-colors sm:px-5 ${phone ? 'text-[16px] text-shadow' : 'text-[14px]'} ${on ? 'text-white' : 'text-white/75 hover:text-white'}`}>
        {t.label}
        {on && <motion.span layoutId="tab-underline" className="absolute inset-x-4 bottom-1.5 h-[3px] rounded-full bg-lime shadow-[0_0_10px_var(--gp-lime)]" transition={{ type: 'spring', stiffness: 500, damping: 34 }} />}
      </button>
    );
  });
  // Phones (as Freeme's Moments): no boxes up here, only the words and icons over a soft shadow at the top of the video.
  if (phone) {
    return (
      <div className="pointer-events-none absolute inset-x-0 top-0 z-20 flex items-center justify-between bg-gradient-to-b from-black/50 via-black/20 to-transparent px-2 pb-6 pt-[calc(0.5rem+env(safe-area-inset-top))]">
        <button type="button" className="icon-shadow pointer-events-auto flex min-h-11 items-center gap-1.5 px-2 text-[13px] font-bold tracking-wide text-white" aria-label="Live now">
          <span className="gp-live-dot h-2 w-2 rounded-full bg-pink shadow-[0_0_10px_var(--gp-pink)]" />
          <Radio size={18} strokeWidth={2} aria-hidden />LIVE
        </button>
        <div className="pointer-events-auto flex items-center" role="tablist" aria-label="Feed">{tabs}</div>
        <button type="button" aria-label="Search" onClick={onSearch} className="icon-shadow pointer-events-auto grid h-11 w-11 place-items-center text-white"><Search size={22} strokeWidth={2.2} /></button>
      </div>
    );
  }
  return (
    <div className="pointer-events-none absolute inset-x-4 top-4 z-20 flex items-center justify-between gap-2 pt-[env(safe-area-inset-top)]">
      <GlassCard interactive className="pointer-events-auto flex min-h-11 items-center gap-2 rounded-full px-3.5 text-[13px] font-semibold tracking-wide">
        <span className="gp-live-dot h-2 w-2 rounded-full bg-pink shadow-[0_0_10px_var(--gp-pink)]" />
        <Radio size={16} strokeWidth={2} aria-hidden />
        LIVE
      </GlassCard>

      <GlassCard className="pointer-events-auto flex min-h-11 items-center rounded-full p-1" role="tablist" aria-label="Feed">
        {tabs}
      </GlassCard>

      <GlassButton label="Search" onClick={onSearch} className="pointer-events-auto rounded-full"><Search size={20} strokeWidth={2} /></GlassButton>
    </div>
  );
}
