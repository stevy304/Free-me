import { useId } from 'react';

/** The Getplay mark: three stripes of one circle (lime, pink, blue). */
export function Mark({ size = 32, className }: { size?: number; className?: string }) {
  const id = useId();
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" role="img" aria-label="Getplay" className={className}>
      <defs>
        <clipPath id={`${id}a`}><polygon points="0,0 100,0 100,16 0,36" /></clipPath>
        <clipPath id={`${id}b`}><polygon points="0,40 100,20 100,46 0,66" /></clipPath>
        <clipPath id={`${id}c`}><polygon points="0,70 100,50 100,100 0,100" /></clipPath>
      </defs>
      <g clipPath={`url(#${id}a)`}><circle cx="57" cy="50" r="42" fill="var(--gp-lime)" /></g>
      <g clipPath={`url(#${id}b)`}><circle cx="50" cy="50" r="42" fill="var(--gp-pink)" /></g>
      <g clipPath={`url(#${id}c)`}><circle cx="43" cy="50" r="42" fill="var(--gp-blue)" /></g>
    </svg>
  );
}

export function Logo({ size = 32, text = true }: { size?: number; text?: boolean }) {
  return (
    <span className="flex items-center gap-2.5">
      <Mark size={size} />
      {text && <span className="font-display text-[20px] font-bold leading-none tracking-tight">getplay</span>}
    </span>
  );
}
