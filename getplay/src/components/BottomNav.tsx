import { motion, type MotionValue } from 'framer-motion';
import { CreateButton } from './CreateButton';
import { NAV, type Place } from './nav';

/**
 * Phones and tablets: Freeme's dock, Getplay's colours. A warm black bar along the bottom edge with an Imigongo band
 * (clay and kaolin zigzags) on top, the places with their names, and Create as the clay diamond in the middle. The
 * place you are on is kaolin white with a clay icon. The thin line above it is the video's progress.
 */
export function BottomNav({ place, onPlace, onCreate, progress, progressKey, showProgress }: {
  place: Place; onPlace: (p: Place) => void; onCreate: () => void;
  /** The real playback position; null for demo scenes, which get a timed line instead. */
  progress: MotionValue<number> | null; progressKey: string; showProgress: boolean;
}) {
  const item = (n: (typeof NAV)[number]) => {
    const on = place === n.id; const Icon = n.icon;
    return (
      <motion.button key={n.id} type="button" aria-label={n.label} aria-current={on ? 'page' : undefined} onClick={() => onPlace(n.id)}
        className={`flex min-h-11 min-w-11 flex-1 flex-col items-center justify-center gap-1 text-[10.5px] font-semibold ${on ? 'text-kaolin' : 'text-[#b0a397] hover:text-kaolin'}`} whileTap={{ scale: 0.9 }}>
        <Icon size={23} strokeWidth={on ? 2.4 : 2} className={on ? 'text-clay' : undefined} />
        <span aria-hidden>{n.label}</span>
      </motion.button>
    );
  };
  return (
    <div className="absolute inset-x-0 bottom-0 z-20 lg:hidden">
      {showProgress && <ProgressLine progress={progress} progressKey={progressKey} className="mx-4 mb-1.5" />}
      <nav aria-label="Main" className="bg-[rgb(20_17_15/0.94)] pb-[env(safe-area-inset-bottom)] backdrop-blur-xl">
        <div aria-hidden className="imigongo-band" />
        <div className="flex h-16 items-center px-1">
          {item(NAV[0])}{item(NAV[1])}
          <div className="flex flex-1 justify-center"><CreateButton onClick={onCreate} size={50} /></div>
          {item(NAV[2])}{item(NAV[3])}
        </div>
      </nav>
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
