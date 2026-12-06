import { useEffect, useRef, useState } from 'react';
import { ChevronDown, ExternalLink, Megaphone } from 'lucide-react';
import type Hls from 'hls.js';
import type { MotionValue } from 'framer-motion';
import { api, type AdEnd, type MomentAd } from '../api';
import { hlsSettings } from '../network';

const host = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; } };
const nativeHls = () => !!document.createElement('video').canPlayType('application/vnd.apple.mpegurl') && !/Chrome|Firefox|Edg/.test(navigator.userAgent);

/**
 * A paid ad between Moments, one screen like a video: clearly marked "Sponsored", the business and a Visit button.
 * Viewers can skip it after 10 seconds (the feed holds still until then, `onLock`), or as soon as it ends. It tells
 * the API once it really starts playing (that is the impression the advertiser pays for) and how it ended: watched,
 * skipped or visited.
 */
export function AdCard({ ad, after, index, active, muted, onMutedChange, progress, onLock, onSkip }: {
  ad: MomentAd; after: string; index: number; active: boolean; muted: boolean; onMutedChange: (m: boolean) => void;
  /** The lime line above the nav: this ad's progress while it is on screen. */
  progress: MotionValue<number>;
  /** Hold the feed still (true) until the ad can be skipped. */
  onLock: (locked: boolean) => void;
  onSkip: () => void;
}) {
  const skipAfter = ad.skipAfterSeconds ?? 10;
  const [left, setLeft] = useState(skipAfter);
  const free = () => { setLeft(0); onLock(false); };
  const el = useRef<HTMLVideoElement>(null);
  const hls = useRef<Hls | null>(null);
  const shown = useRef<Promise<string | null> | null>(null);
  const ended = useRef(false);

  const report = (type: AdEnd) => {
    if (ended.current && type !== 'CLICK') return;
    if (type !== 'CLICK') ended.current = true;
    const ms = (el.current?.currentTime ?? 0) * 1000;
    void shown.current?.then((id) => { if (id) void api.adEnded(id, type, ms).catch(() => undefined); });
  };

  useEffect(() => {
    const video = el.current;
    if (!video || !ad.playbackUrl) return;
    if (!active) { video.pause(); if (shown.current) report('SKIP'); return; }
    progress.set(0);
    if (left > 0) onLock(true);
    // An ad that cannot play (blocked, offline) never holds the feed.
    const stuck = setTimeout(() => { if (!shown.current) free(); }, 5000);
    let cancelled = false;
    const go = () => { video.muted = muted; void video.play().catch(() => { video.muted = true; onMutedChange(true); void video.play().catch(() => undefined); }); };
    if (video.src || hls.current) { go(); return; }
    if (nativeHls()) { video.src = ad.playbackUrl; go(); }
    else void import('hls.js/light').then(({ default: H }) => {
      if (cancelled) return;
      if (!H.isSupported()) { video.src = ad.playbackUrl!; go(); return; }
      const h = new H({ capLevelToPlayerSize: true, maxBufferLength: 15, ...hlsSettings('short') });
      hls.current = h; h.loadSource(ad.playbackUrl!); h.attachMedia(video); go();
    });
    return () => { cancelled = true; clearTimeout(stuck); };
  }, [active]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (el.current) el.current.muted = muted; }, [muted]);
  useEffect(() => () => { hls.current?.destroy(); }, []);

  return (
    <section data-index={index} aria-label={`Sponsored: ${ad.businessName}, ${ad.headline}`} aria-current={active || undefined}
      className="relative h-full w-full shrink-0 snap-start snap-always overflow-hidden bg-base">
      <video ref={el} playsInline poster={ad.thumbnailUrl ?? undefined} muted={muted} preload="none" aria-label={ad.headline}
        className="absolute inset-0 h-full w-full object-cover"
        onPlaying={() => { if (!shown.current) shown.current = api.adShown(ad.campaignId, after).then((r) => r.impressionId).catch(() => null); }}
        onTimeUpdate={(e) => {
          const t = e.currentTarget.currentTime; const d = e.currentTarget.duration || ad.durationSeconds;
          if (active && d) progress.set(t / d);
          if (left > 0) { const l = Math.max(0, Math.ceil(skipAfter - t)); if (l === 0) free(); else if (l !== left) setLeft(l); }
        }}
        onEnded={() => { report('COMPLETE'); free(); }}
        onClick={() => { const v = el.current; if (v) { if (v.paused) void v.play().catch(() => undefined); else v.pause(); } }} />
      <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-3/5 bg-gradient-to-t from-black/85 via-black/40 to-transparent" />

      {active && (left > 0
        ? <p role="status" className="glass absolute bottom-[200px] right-3 z-10 sm:bottom-[210px] lg:bottom-[112px] rounded-full px-3.5 py-2 text-[13px] font-semibold tabular-nums">Skip in {left}</p>
        : <button type="button" onClick={onSkip} className="glass glass-interactive absolute bottom-[200px] right-3 z-10 sm:bottom-[210px] lg:bottom-[112px] flex min-h-10 items-center gap-1 rounded-full px-4 text-[14px] font-bold">Skip<ChevronDown size={16} aria-hidden /></button>)}
      <div className="glass glass-reading absolute bottom-[94px] left-3 right-3 z-10 sm:bottom-[104px] flex items-center gap-3 rounded-3xl p-3.5 lg:bottom-5">
        <span aria-hidden className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-lime font-display text-[20px] font-extrabold text-base">{ad.businessName.trim().charAt(0).toUpperCase() || 'A'}</span>
        <div className="min-w-0 flex-1 leading-tight">
          <p className="flex items-center gap-2 text-[12px] font-semibold text-white/85">
            <span className="inline-flex items-center gap-1 rounded-full bg-pink px-2 py-0.5 text-[11px] font-extrabold uppercase tracking-wide text-white"><Megaphone size={11} aria-hidden />Sponsored</span>
            <span className="truncate">{host(ad.destinationUrl)}</span>
          </p>
          <p className="mt-1 truncate text-[15px] font-bold">{ad.businessName}</p>
          <p className="line-clamp-2 text-[14px] text-white/90">{ad.headline}</p>
        </div>
        <a href={ad.destinationUrl} target="_blank" rel="noopener noreferrer nofollow sponsored" onClick={() => { el.current?.pause(); report('CLICK'); }}
          className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full bg-lime px-4 text-[14px] font-bold text-base shadow-[0_0_20px_rgba(198,255,61,0.35)]">
          Visit<ExternalLink size={15} aria-hidden />
        </a>
      </div>
    </section>
  );
}
