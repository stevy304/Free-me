import { forwardRef } from 'react';
import { motion, type HTMLMotionProps } from 'framer-motion';
import { cx } from '../lib';

type Props = HTMLMotionProps<'div'> & {
  /** Lifts 4px, brightens its border and glows lime on hover and press. */
  interactive?: boolean;
};

/** The one frosted-glass surface every Getplay panel is made from (the look lives in `.glass`, index.css). */
export const GlassCard = forwardRef<HTMLDivElement, Props>(function GlassCard({ interactive, className, ...rest }, ref) {
  return (
    <motion.div
      ref={ref}
      className={cx('glass', interactive && 'glass-interactive', className)}
      whileHover={interactive ? { y: -4 } : undefined}
      whileTap={interactive ? { y: -1, scale: 0.98 } : undefined}
      transition={{ type: 'spring', stiffness: 380, damping: 26 }}
      {...rest}
    />
  );
});

type ButtonProps = HTMLMotionProps<'button'> & { label: string };

/** A glass button: at least 44px, always with an accessible name. */
export const GlassButton = forwardRef<HTMLButtonElement, ButtonProps>(function GlassButton({ label, className, children, ...rest }, ref) {
  return (
    <motion.button
      ref={ref}
      type="button"
      aria-label={label}
      className={cx('glass glass-interactive grid min-h-11 min-w-11 place-items-center', className)}
      whileHover={{ y: -4 }}
      whileTap={{ y: -1, scale: 0.94 }}
      transition={{ type: 'spring', stiffness: 380, damping: 26 }}
      {...rest}
    >
      {children}
    </motion.button>
  );
});
