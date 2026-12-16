import { motion, useReducedMotion } from 'framer-motion';
import type { Clip } from '../data';

/** A generated, drifting scene standing in for a video, painted from the clip's palette. Moves only while it is the clip on screen. */
export function VideoScene({ clip, active }: { clip: Clip; active: boolean }) {
  const still = useReducedMotion() || !active;
  const [a, b, c] = clip.palette;
  const orb = (color: string, size: number, left: string, top: string, dx: number, dy: number, seconds: number) => (
    <motion.div
      className="absolute rounded-full will-change-transform"
      style={{ width: size, height: size, left, top, background: `radial-gradient(circle at 35% 35%, ${color}, transparent 68%)`, filter: 'blur(8px)' }}
      animate={still ? { x: 0, y: 0 } : { x: [0, dx, 0], y: [0, dy, 0] }}
      transition={{ duration: seconds, repeat: Infinity, ease: 'easeInOut' }}
    />
  );
  return (
    <div aria-hidden className="absolute inset-0 overflow-hidden" style={{ background: `linear-gradient(160deg, ${c} 0%, #0a0a0f 90%)` }}>
      {orb(a, 520, '-25%', '6%', 90, 60, 9)}
      {orb(b, 480, '30%', '38%', -80, -70, 11)}
      {orb(c, 420, '-5%', '60%', 60, -40, 13)}
      <motion.div
        className="absolute left-1/2 top-[34%] h-56 w-56 -translate-x-1/2 rounded-full border border-white/30"
        animate={still ? { scale: 1, opacity: 0.35 } : { scale: [1, 1.18, 1], opacity: [0.35, 0.1, 0.35] }}
        transition={{ duration: 5, repeat: Infinity, ease: 'easeInOut' }}
      />
      <div className="absolute inset-0 bg-black/20" />
    </div>
  );
}
