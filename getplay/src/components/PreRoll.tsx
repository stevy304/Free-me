import { useEffect, useRef, useState } from 'react';
import { ChevronRight, ExternalLink, Megaphone } from 'lucide-react';
import type Hls from 'hls.js';
import { api, type AdEnd, type MomentAd } from '../api';
import { hlsSettings } from '../network';

const host = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; } };
const nativeHls = () => !!document.createElement('video').canPlayType('application/vnd.apple.mpegurl') && !/Chrome|Firefox|Edg/.test(navigator.userAgent);

/**
 * The ad before a video, over the player: "Sponsored", the business, Visit, and "Skip ad" once its skip time
 * (10 seconds) has passed. `onDone` hands over to the video when it ends, is skipped or cannot play.
 */
export function PreRoll({ ad, videoId, onDone }: { ad: MomentAd; videoId: string; onDone: () => void }) {
  const el = useRef<HTMLVideoElement>(null);
  const shown = useRef<Promise<string | null> | null>(null);
  const finished = useRef(false);
  const skipAfter = ad.skipAfterSeconds ?? 10;
  const [left, setLeft] = useState(skipAfter);
  const [progress, setProgress] = useState(0);

  const end = (type: AdEnd) => {
    if (type !== 'CLICK') { if (finished.current) return; finished.current = true; }
    const ms = (el.current?.currentTime ?? 0) * 1000;
    void shown.current?.then((id) => { if (id) void api.adEnded(id, type, ms).catch(() => undefined); });
    if (type !== 'CLICK') onDone();
  };

  useEffect(() => {
    const v = el.current; if (!v || !ad.playbackUrl) { onDone(); return; }
    let hls: Hls | null = null; let cancelled = false;
    const play = () => { void v.play().catch(() => { v.muted = true; void v.play().catch(() => undefined); }); };
    // An ad that cannot start (blocked, offline) never keeps the video from playing.
    const stuck = setTimeout(() => { if (!shown.current && !finished.current) { finished.current = true; onDone(); } }, 6000);
    if (nativeHls()) { v.src = ad.playbackUrl; play(); }
    else void import('hls.js/light').then(({ default: H }) => {
      if (cancelled) return;
      if (!H.isSupported()) { v.src = ad.playbackUrl!; play(); return; }
      hls = new H({ capLevelToPlayerSize: true, maxBufferLength: 15, ...hlsSettings('short') }); hls.loadSource(ad.playbackUrl!); hls.attachMedia(v); play();
    });
    return () => { cancelled = true; clearTimeout(stuck); hls?.destroy(); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="absolute inset-0 z-[5] bg-black" aria-label={`Sponsored: ${ad.businessName}, ${ad.headline}`}>
      <video ref={el} playsInline poster={ad.thumbnailUrl ?? undefined} aria-label={ad.headline} className="h-full w-full object-contain"
        onPlaying={() => { if (!shown.current) shown.current = api.preRollShown(ad.campaignId, videoId).then((r) => r.impressionId).catch(() => null); }}
        onTimeUpdate={(e) => {
          const t = e.currentTarget.currentTime; const d = e.currentTarget.duration || ad.durationSeconds;
          if (d) setProgress(t / d);
          const l = Math.max(0, Math.ceil(skipAfter - t)); if (l !== left) setLeft(l);
        }}
        onEnded={() => end('COMPLETE')} />
      <div className="absolute inset-x-0 bottom-0 h-1 bg-white/20"><div className="h-full bg-gold" style={{ width: `${progress * 100}%` }} /></div>
      <div className="absolute bottom-3 left-3 flex max-w-[60%] items-center gap-2 rounded-2xl bg-black/65 p-2 pr-3">
        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-gold px-2 py-0.5 text-[11px] font-extrabold uppercase text-ink"><Megaphone size={11} aria-hidden />Ad</span>
        <span className="min-w-0 leading-tight"><span className="block truncate text-[13px] font-bold">{ad.businessName}</span><span className="block truncate text-[12px] text-white/75">{host(ad.destinationUrl)}</span></span>
        <a href={ad.destinationUrl} target="_blank" rel="noopener noreferrer nofollow sponsored" onClick={() => { el.current?.pause(); end('CLICK'); }}
          className="inline-flex min-h-9 shrink-0 items-center gap-1 rounded-full bg-clay px-3 text-[13px] font-bold text-kaolin">Visit<ExternalLink size={13} aria-hidden /></a>
      </div>
      {left > 0
        ? <p role="status" className="absolute bottom-3 right-3 rounded-full bg-black/65 px-3 py-2 text-[13px] font-semibold tabular-nums">Skip in {left}</p>
        : <button type="button" onClick={() => end('SKIP')} className="absolute bottom-3 right-3 inline-flex min-h-10 items-center gap-1 rounded-full bg-black/75 px-4 text-[14px] font-bold ring-1 ring-white/40 hover:bg-black/90">Skip ad<ChevronRight size={16} aria-hidden /></button>}
    </div>
  );
}
