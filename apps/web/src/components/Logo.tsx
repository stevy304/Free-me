import Link from 'next/link';

/**
 * Getplay brand: a disc cut by two diagonal slices, lime over pink over blue. The colours are the brand's own and do
 * not change with the theme (see getplay/public/getplay-mark.svg).
 */
export function LogoMark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" aria-hidden="true" className="shrink-0">
      <defs>
        <clipPath id="gp-s1"><polygon points="0,0 100,0 100,16 0,36" /></clipPath>
        <clipPath id="gp-s2"><polygon points="0,40 100,20 100,46 0,66" /></clipPath>
        <clipPath id="gp-s3"><polygon points="0,70 100,50 100,100 0,100" /></clipPath>
      </defs>
      <g clipPath="url(#gp-s1)"><circle cx="57" cy="50" r="42" fill="#C6FF3D" /></g>
      <g clipPath="url(#gp-s2)"><circle cx="50" cy="50" r="42" fill="#FF3D81" /></g>
      <g clipPath="url(#gp-s3)"><circle cx="43" cy="50" r="42" fill="#3D5BFF" /></g>
    </svg>
  );
}

/** The wordmark: "getplay" in the display face. */
export function Wordmark({ className = 'text-[22px]' }: { className?: string }) {
  return <span className={`font-display font-bold tracking-[-0.04em] text-ink ${className}`}>getplay</span>;
}

export function Logo() {
  return (
    <Link href="/" aria-label="Getplay home" className="flex shrink-0 items-center gap-2 rounded-lg px-1 py-1 text-ink">
      <LogoMark size={30} />
      <Wordmark className="text-[19px] max-[339px]:hidden sm:text-[20px] md:max-lg:hidden" />
    </Link>
  );
}
