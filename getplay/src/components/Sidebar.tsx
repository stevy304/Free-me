import { motion } from 'framer-motion';
import { CreateButton } from './CreateButton';
import { GlassCard } from './GlassCard';
import { Logo } from './Logo';
import { NAV, type Screen } from './nav';

/** Desktop navigation: a floating glass sidebar on the left. */
export function Sidebar({ screen, onScreen, onCreate }: { screen: Screen; onScreen: (s: Screen) => void; onCreate: () => void }) {
  return (
    <GlassCard className="hidden h-[calc(100dvh-2rem)] w-[220px] shrink-0 flex-col p-4 lg:flex" role="navigation" aria-label="Main">
      <div className="px-2 pb-6 pt-2"><Logo /></div>
      <ul className="flex flex-col gap-1">
        {NAV.map((n) => {
          const on = screen === n.id; const Icon = n.icon;
          return (
            <li key={n.id}>
              <motion.button type="button" aria-current={on ? 'page' : undefined} onClick={() => onScreen(n.id)} whileHover={{ x: 4 }} whileTap={{ scale: 0.97 }}
                className={`relative flex min-h-11 w-full items-center gap-3 rounded-2xl px-3 text-[15px] font-semibold ${on ? 'bg-white/15 text-white' : 'text-white/75 hover:bg-white/10 hover:text-white'}`}>
                {on && <motion.span layoutId="side-bar" className="absolute inset-y-2 left-0 w-1 rounded-full bg-lime shadow-[0_0_10px_var(--gp-lime)]" transition={{ type: 'spring', stiffness: 500, damping: 34 }} />}
                <Icon size={22} strokeWidth={2} />{n.label}
              </motion.button>
            </li>
          );
        })}
      </ul>
      <div className="mt-6 flex justify-center"><CreateButton onClick={onCreate} size={60} /></div>
      <p className="mt-auto px-2 text-[12px] text-white/60">Up and down arrow keys move between videos.</p>
    </GlassCard>
  );
}
