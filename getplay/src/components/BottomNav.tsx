import { motion, type MotionValue } from 'framer-motion';
import { GlassCard } from './GlassCard';
import { CreateButton } from './CreateButton';
import { NAV, type Screen } from './nav';

/** Floats above the video with margin on all sides; the centre button is Create. The thin lime line above it is the video's progress. */
export function BottomNav({ screen, onScreen, onCreate, progress, progressKey, showProgress }: {
  screen: Screen; onScreen: (s: Screen) => void; onCreate: () => void;
  /** The real playback position; null for demo scenes, which get a timed line instead. */
  progress: MotionValue<number> | null; progressKey: string; showProgress: boolean;
}) {
  const item = (n: (typeof NAV)[number]) => {
    const on = screen === n.id; const Icon = n.icon;
    return (
      <motion.button key={n.id} type="button" aria-label={n.label} aria-current={on ? 'page' : undefined} onClick={() => onScreen(n.id)}
        className={`relative grid min-h-11 min-w-11 flex-1 place-items-center rounded-2xl py-1 ${on ? 'text-white' : 'text-white/70 hover:text-white'}`} whileTap={{ scale: 0.9 }}>
        <Icon size={24} strokeWidth={2} />
        <span className="text-[11px] font-semibold">{n.label}</span>
        {on && <motion.span layoutId="nav-dot" className="absolute -top-0.5 h-1 w-6 rounded-full bg-lime shadow-[0_0_10px_var(--gp-lime)]" transition={{ type: 'spring', stiffness: 500, damping: 34 }} />}
      </motion.button>
    );
  };
  return (
    <div className="absolute inset-x-3 bottom-3 z-20 pb-[env(safe-area-inset-bottom)] sm:inset-x-4 sm:bottom-4 lg:hidden">
      {showProgress && (
        <ProgressLine progress={progress} progressKey={progressKey} className="mx-3 mb-2" />
      )}
      <GlassCard className="flex items-center justify-between gap-1 rounded-[26px] px-1.5 py-1.5 sm:rounded-[28px] sm:px-2 sm:py-2">
        {item(NAV[0])}{item(NAV[1])}
        <div className="flex flex-1 justify-center"><CreateButton onClick={onCreate} /></div>
        {item(NAV[2])}{item(NAV[3])}
      </GlassCard>
    </div>
  );
}

/** The thin lime line: how far into the video on screen. */
export function ProgressLine({ progress, progressKey, className = '' }: { progress: MotionValue<number> | null; progressKey: string; className?: string }) {
  return (
    <div className={`h-[3px] overflow-hidden rounded-full bg-white/20 ${className}`} aria-hidden>
      {progress
        ? <motion.div className="h-full w-full origin-left rounded-full bg-lime shadow-[0_0_8px_var(--gp-lime)]" style={{ scaleX: progress }} />
        : <div key={progressKey} className="gp-progress h-full w-full rounded-full bg-lime shadow-[0_0_8px_var(--gp-lime)]" />}
    </div>
  );
}
