'use client';

import { useId, useState } from 'react';

/** A small trend line with no axes, for key-number tiles. Takes the colour of the text (`currentColor`). */
export function Sparkline({ values, className }: { values: number[]; className?: string }) {
  const id = useId();
  if (values.length < 2) return <svg className={className} aria-hidden />;
  const max = Math.max(...values, 1);
  const pts = values.map((v, i) => [(i / (values.length - 1)) * 100, 30 - (v / max) * 28]);
  const line = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(2)},${y.toFixed(2)}`).join(' ');
  return (
    <svg viewBox="0 0 100 32" preserveAspectRatio="none" className={className} aria-hidden>
      <defs><linearGradient id={id} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="currentColor" stopOpacity="0.25" /><stop offset="1" stopColor="currentColor" stopOpacity="0" /></linearGradient></defs>
      <path d={`${line} L100,32 L0,32 Z`} fill={`url(#${id})`} />
      <path d={line} fill="none" stroke="currentColor" strokeWidth="1.8" vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

/** Up or down against the previous period, as a coloured chip. */
export function Delta({ now, before, label }: { now: number; before: number; label: string }) {
  if (!before && !now) return <span className="text-[12px] text-faint">—</span>;
  const pct = before ? Math.round(((now - before) / before) * 100) : 100;
  const up = pct >= 0;
  return (
    <span className="flex items-center gap-1.5 text-[12px]" title={label}>
      <span className={`rounded-full px-1.5 py-0.5 font-semibold tabular-nums ${up ? 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400' : 'bg-danger/10 text-danger'}`}>{up ? '▲' : '▼'} {Math.abs(pct)}%</span>
      <span className="text-muted">{label}</span>
    </span>
  );
}

/**
 * Daily values as a smooth area with a hover read-out. `tone="light"` draws in white for coloured backgrounds.
 * The SVG stretches to the width; labels are HTML so text never scales.
 */
export function AreaChart({ values, labels, locale, height = 180, tone = 'brand', label }: { values: number[]; labels: string[]; locale: string; height?: number; tone?: 'brand' | 'light'; label: string }) {
  const id = useId();
  const [hover, setHover] = useState<number | null>(null);
  const n = values.length;
  const max = Math.max(...values, 1);
  const x = (i: number) => (n > 1 ? (i / (n - 1)) * 100 : 50);
  const y = (v: number) => 96 - (v / max) * 88;
  const line = values.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(2)},${y(v).toFixed(2)}`).join(' ');
  const color = tone === 'light' ? 'text-white' : 'text-brand';
  const day = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString(locale, { month: 'short', day: 'numeric', timeZone: 'UTC' });
  const h = hover ?? n - 1;
  return (
    <figure className={`relative ${color}`} aria-label={label}>
      <div className={`mb-1 flex items-baseline justify-between text-[12px] ${tone === 'light' ? 'text-white/80' : 'text-muted'}`}>
        <span>{n ? day(labels[h]) : ''}</span>
        <span className={`font-semibold tabular-nums ${tone === 'light' ? 'text-white' : 'text-ink'}`}>{n ? values[h].toLocaleString(locale) : ''}</span>
      </div>
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" style={{ height }} className="block w-full overflow-visible"
        onMouseLeave={() => setHover(null)}
        onMouseMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); setHover(Math.max(0, Math.min(n - 1, Math.round(((e.clientX - r.left) / r.width) * (n - 1))))); }}>
        <defs><linearGradient id={id} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="currentColor" stopOpacity="0.35" /><stop offset="1" stopColor="currentColor" stopOpacity="0" /></linearGradient></defs>
        {[24, 48, 72].map((g) => <line key={g} x1="0" x2="100" y1={g} y2={g} stroke="currentColor" strokeOpacity="0.12" vectorEffect="non-scaling-stroke" />)}
        {n > 0 && <path d={`${line} L${x(n - 1)},100 L${x(0)},100 Z`} fill={`url(#${id})`} />}
        {n > 0 && <path d={line} fill="none" stroke="currentColor" strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />}
        {n > 0 && <line x1={x(h)} x2={x(h)} y1="0" y2="100" stroke="currentColor" strokeOpacity="0.35" strokeDasharray="2 2" vectorEffect="non-scaling-stroke" />}
      </svg>
      {n > 0 && <span aria-hidden className="pointer-events-none absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-current ring-4 ring-current/20" style={{ left: `${x(h)}%`, top: `calc(20px + ${(y(values[h]) / 100) * height}px)` }} />}
      <div className={`mt-1 flex justify-between text-[11px] ${tone === 'light' ? 'text-white/70' : 'text-faint'}`}><span>{n ? day(labels[0]) : ''}</span><span>{n ? day(labels[n - 1]) : ''}</span></div>
    </figure>
  );
}
