import { useSyncExternalStore } from 'react';

export const cx = (...parts: Array<string | false | null | undefined>) => parts.filter(Boolean).join(' ');

const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });
/** 12400 -> "12.4K" */
export const count = (n: number) => compact.format(n);

/** True while the media query matches (re-renders when it changes). */
export function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (notify) => { const m = window.matchMedia(query); m.addEventListener('change', notify); return () => m.removeEventListener('change', notify); },
    () => window.matchMedia(query).matches,
    () => false,
  );
}

/**
 * Phones (narrower than 640px), as on Freeme's Moments: the video takes the whole screen and the controls float over
 * it with a shadow instead of sitting on glass, so more of the picture shows.
 */
export const usePhone = () => !useMedia('(min-width: 640px)');

const rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto', style: 'narrow' });
/** "3h ago", "yesterday": how long ago an ISO time was. */
export function ago(iso: string): string {
  const s = (new Date(iso).getTime() - Date.now()) / 1000;
  const steps: Array<[number, Intl.RelativeTimeFormatUnit]> = [[60, 'second'], [60, 'minute'], [24, 'hour'], [7, 'day'], [4.35, 'week'], [12, 'month'], [Infinity, 'year']];
  let v = s;
  for (const [size, unit] of steps) {
    if (Math.abs(v) < size) return unit === 'second' ? 'now' : rtf.format(Math.round(v), unit);
    v /= size;
  }
  return '';
}
