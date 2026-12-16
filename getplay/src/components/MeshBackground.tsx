import { motion, useReducedMotion } from 'framer-motion';

interface Blob { color: string; size: number; opacity: number; x: [string, string]; y: [string, string]; seconds: number }

/** Large, heavily blurred colour blobs on the dark base. Slow and low in opacity, so text on top stays readable. */
const BLOBS: Blob[] = [
  { color: 'var(--gp-lime)', size: 620, opacity: 0.28, x: ['-12%', '18%'], y: ['-10%', '14%'], seconds: 38 },
  { color: 'var(--gp-pink)', size: 700, opacity: 0.34, x: ['62%', '38%'], y: ['6%', '40%'], seconds: 44 },
  { color: 'var(--gp-blue)', size: 760, opacity: 0.38, x: ['10%', '44%'], y: ['62%', '36%'], seconds: 52 },
];

export function MeshBackground() {
  const still = useReducedMotion();
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 -z-10 overflow-hidden bg-base">
      {BLOBS.map((b, i) => (
        <motion.div
          key={i}
          className="absolute rounded-full will-change-transform"
          style={{ width: b.size, height: b.size, background: b.color, opacity: b.opacity, filter: 'blur(130px)', left: b.x[0], top: b.y[0] }}
          animate={still ? undefined : { left: b.x, top: b.y }}
          transition={{ duration: b.seconds, repeat: Infinity, repeatType: 'mirror', ease: 'easeInOut' }}
        />
      ))}
      {/* A whisper of grain keeps the big gradients from banding. */}
      <div className="absolute inset-0 opacity-[0.05]" style={{ backgroundImage: 'radial-gradient(rgba(255,255,255,.9) 1px, transparent 1px)', backgroundSize: '3px 3px' }} />
    </div>
  );
}
