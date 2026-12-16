import { motion } from 'framer-motion';
import { Plus } from 'lucide-react';

/**
 * Create: the Imigongo diamond in red clay (as on Freeme), with a kaolin-white plus. The diamond is cut from a square,
 * so the button keeps a square hit area of at least 44px.
 */
export function CreateButton({ onClick, size = 52 }: { onClick: () => void; size?: number }) {
  return (
    <motion.button type="button" aria-label="Create a video" onClick={onClick}
      className="relative grid shrink-0 place-items-center" style={{ width: size, height: size }}
      whileHover={{ y: -3, scale: 1.05 }} whileTap={{ scale: 0.9 }} transition={{ type: 'spring', stiffness: 420, damping: 22 }}>
      <span aria-hidden className="diamond absolute inset-0 bg-clay" />
      <span aria-hidden className="diamond absolute inset-0 bg-[linear-gradient(160deg,rgba(255,255,255,0.25),transparent_55%)]" />
      <Plus size={Math.round(size * 0.46)} strokeWidth={2.6} className="relative text-kaolin" />
    </motion.button>
  );
}
