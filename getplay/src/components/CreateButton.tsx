import { motion } from 'framer-motion';
import { Plus } from 'lucide-react';

/** Lime fill with a pink edge on one side and a blue edge on the other: the brand's three colours in one button. */
export function CreateButton({ onClick, size = 52 }: { onClick: () => void; size?: number }) {
  return (
    <motion.button type="button" aria-label="Create a video" onClick={onClick}
      className="grid place-items-center rounded-[18px] bg-lime text-base"
      style={{ width: size + 8, height: size - 4, boxShadow: '-4px 0 0 var(--gp-pink), 4px 0 0 var(--gp-blue), 0 8px 24px rgba(0,0,0,.35)' }}
      whileHover={{ y: -4, boxShadow: '-4px 0 0 var(--gp-pink), 4px 0 0 var(--gp-blue), 0 0 24px rgba(198,255,61,.55)' }}
      whileTap={{ y: -1, scale: 0.94 }} transition={{ type: 'spring', stiffness: 420, damping: 22 }}>
      <Plus size={26} strokeWidth={2.5} />
    </motion.button>
  );
}
