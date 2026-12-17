'use client';

import { useEffect, useRef, useState } from 'react';
import type Hls from 'hls.js';
import * as Icon from '@/components/icons';
import { hlsSettings } from '@/lib/network';
import { AdAvatar, adTarget, type AdAction, type AdAdvertiser } from '@/components/player/AdActionBar';

export interface MomentAdData { campaignId: string; headline: string; businessName: string; advertiser?: AdAdvertiser; action?: AdAction; destinationUrl: string | null; playbackUrl: string | null; thumbnailUrl: string | null; durationSeconds: number; skipAfterSeconds?: number }

const post = (path: string, body: object) => fetch(`/api${path}`, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

/**
 * An ad between Moments (like ads between Shorts): full screen, "Sponsored", the business and "Visit". Viewers can skip
 * it after 10 seconds (the feed holds still until then, `onLock`), or scroll on once it ends. It reports that it was shown (after the Moment `after`) and how it ended. Creators are paid from
 * the Moments pool by their Moments views, not by which Moment the ad followed.
 */
export function MomentAd({ ad, after, active, muted, setMuted, onLock, onSkip }: {
  ad: MomentAdData; after: string; active: boolean; muted: boolean; setMuted: (m: boolean) => void; onLock: (locked: boolean) => void; onSkip: () => void;
}) {
  const skipAfter = ad.skipAfterSeconds ?? 10;
  const [left, setLeft] = useState(skipAfter);
  const free = () => { setLeft(0); onLock(false); };
  const el = useRef<HTMLVideoElement>(null);
  const hls = useRef<Hls | null>(null);
  const imp = useRef<Promise<string | null> | null>(null);
  const ended = useRef(false);
  const [progress, setProgress] = useState(0);
  // The view counts once the ad played 5 seconds (or to the end of a shorter ad).
  const viewed = useRef(false);

  const report = (type: 'VIEW' | 'COMPLETE' | 'SKIP' | 'CLICK') => void imp.current?.then((id) => {
    if (id) void post(`/ads/impressions/${id}/events`, { type, ms: Math.round((el.current?.currentTime ?? 0) * 1000) }).catch(() => undefined);
  });

  useEffect(() => {
    const video = el.current; if (!video || !ad.playbackUrl) return;
    if (!active) {
      video.pause();
      // Scrolled past before the end: skipped.
      if (imp.current && !ended.current) { ended.current = true; report('SKIP'); }
      return;
    }
    if (left > 0) onLock(true);
    // An ad that cannot play (blocked, offline) never holds the feed.
    const stuck = setTimeout(() => { if (!imp.current) free(); }, 5000);
    let cancelled = false;
    const go = () => { video.muted = muted; void video.play().catch(() => { video.muted = true; setMuted(true); void video.play().catch(() => undefined); }); };
    if (video.src || hls.current) { go(); return; }
    if (video.canPlayType('application/vnd.apple.mpegurl') && !/Chrome|Firefox|Edg/.test(navigator.userAgent)) { video.src = ad.playbackUrl; go(); }
    else import('hls.js').then(({ default: H }) => {
      if (cancelled || !H.isSupported()) return;
      const h = new H({ capLevelToPlayerSize: true, maxBufferLength: 15, ...hlsSettings('short') });
      hls.current = h; h.loadSource(ad.playbackUrl!); h.attachMedia(video); go();
    });
    return () => { cancelled = true; clearTimeout(stuck); };
  }, [active]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (el.current) el.current.muted = muted; }, [muted]);
  useEffect(() => () => { hls.current?.destroy(); }, []);

  const target = adTarget(ad);
  return (
    <section aria-label={`Sponsored: ${ad.headline}`} className="relative flex h-full snap-start snap-always items-center justify-center sm:py-3">
      <div className="relative h-full w-full overflow-hidden bg-black text-white sm:aspect-[9/16] sm:w-auto sm:max-h-[calc(100dvh-6.5rem)] sm:rounded-2xl sm:shadow-[var(--shadow)]">
      <video ref={el} playsInline loop={false} poster={ad.thumbnailUrl ?? undefined} className="h-full w-full object-contain"
        onPlaying={() => { if (!imp.current) imp.current = post('/ads/impressions', { campaignId: ad.campaignId, videoId: after, placement: 'MOMENTS' }).then((r) => r.json()).then((j) => j.impressionId ?? null).catch(() => null); }}
        onTimeUpdate={(e) => {
          const t = e.currentTarget.currentTime; const d = e.currentTarget.duration || ad.durationSeconds;
          setProgress(d ? t / d : 0);
          if (!viewed.current && t >= Math.min(5, Math.max(1, d - 0.5))) { viewed.current = true; report('VIEW'); }
          if (left > 0) { const l = Math.max(0, Math.ceil(skipAfter - t)); if (l === 0) free(); else if (l !== left) setLeft(l); }
        }}
        onEnded={() => { if (!ended.current) { ended.current = true; report('COMPLETE'); } free(); }}
        onClick={() => { const v = el.current; if (v) { if (v.paused) void v.play().catch(() => undefined); else v.pause(); } }} />
      <button type="button" onClick={() => setMuted(!muted)} aria-label={muted ? 'Turn sound on' : 'Mute'} className="absolute right-3 top-3 grid h-10 w-10 place-items-center rounded-full bg-black/55 hover:bg-black/75">
        {muted ? <Icon.VolumeOff size={20} /> : <Icon.VolumeHigh size={20} />}
      </button>
      {active && (left > 0
        ? <p role="status" className="absolute left-3 top-[calc(4rem+env(safe-area-inset-top))] rounded-full bg-black/60 px-3 py-1.5 text-[13px] font-semibold tabular-nums md:top-3">Skip in {left}</p>
        : <button type="button" onClick={onSkip} className="absolute left-3 top-[calc(4rem+env(safe-area-inset-top))] inline-flex h-10 items-center gap-1 rounded-full bg-black/65 px-4 text-[14px] font-bold hover:bg-black/80 md:top-3">Skip<Icon.ChevronDown size={16} /></button>)}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-40 bg-gradient-to-t from-black/80 to-transparent" />
      {/* Like Reels ads: who is advertising, the headline, then one full-width button. */}
      <div className="absolute inset-x-3 bottom-5 space-y-3">
        <div className="flex items-center gap-2.5">
          <AdAvatar ad={ad} size={40} />
          <div className="min-w-0 leading-tight">
            <p className="flex items-center gap-1 text-[15px] font-bold"><span className="truncate">{ad.advertiser?.name ?? ad.businessName}</span>{ad.advertiser?.verified && <Icon.Verified size={15} className="shrink-0 text-[#3ea6ff]" />}</p>
            <p className="text-[12px] text-white/75">Sponsored</p>
          </div>
        </div>
        <p className="line-clamp-2 text-[14px] text-white/90">{ad.headline}</p>
        {target && (
          <a href={target.href} {...(target.external ? { target: '_blank', rel: 'noopener noreferrer nofollow sponsored' } : {})} onClick={() => { el.current?.pause(); report('CLICK'); }}
            className="flex h-12 w-full items-center justify-between rounded-xl bg-gradient-to-r from-[#1f6fe5] to-[#3ea6ff] px-4 text-[15px] font-bold text-white shadow-lg hover:brightness-110">
            <span className="flex items-center gap-2">{target.phone ? <Icon.Phone size={17} /> : target.external ? <Icon.ExternalLink size={17} /> : <Icon.Message size={17} />}{target.label}</span><Icon.ChevronRight size={20} />
          </a>
        )}
      </div>
      <div className="absolute inset-x-0 bottom-0 h-1 bg-white/20"><div className="h-full bg-[#e8b04a]" style={{ width: `${progress * 100}%` }} /></div>
      </div>
    </section>
  );
}
