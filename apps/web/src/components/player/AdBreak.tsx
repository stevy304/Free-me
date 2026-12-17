'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AdActionBar, AdAvatar, type AdAction, type AdAdvertiser } from './AdActionBar';
import type Hls from 'hls.js';
import * as Icon from '@/components/icons';
import { hlsSettings, weakConnection } from '@/lib/network';

/** A business's campaign, played from our own storage. */
export interface HouseSlot {
  at: number;
  ad: { campaignId: string; headline: string; businessName: string; advertiser?: AdAdvertiser; action?: AdAction; destinationUrl: string | null; playbackUrl: string | null; thumbnailUrl: string | null; durationSeconds: number; skipAfterSeconds: number };
}
/** A slot no business campaign took: video and audio ad networks to try in order, played with Google's IMA SDK (GoogleAdBreak). */
export interface NetworkSlot { at: number; networks: { id: string; format: 'video' | 'audio'; url: string }[]; podcast?: boolean }
export type AdSlot = HouseSlot | NetworkSlot;

const post = (path: string, body: object) => fetch(`/api${path}`, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/**
 * One ad over the player, before (or part-way through) the video: the ad plays full-frame with a small
 * "Sponsored" label, the business card and "Visit" bottom-left, and "Skip" bottom-right once allowed.
 * Reports that it was shown and how it ended, so businesses see results and creators are paid by ads shown.
 */
export function AdBreak({ slot, videoId, muted, onDone }: { slot: HouseSlot; videoId: string; muted: boolean; onDone: () => void }) {
  const el = useRef<HTMLVideoElement>(null);
  const imp = useRef<Promise<string | null> | null>(null);
  const [t, setT] = useState(0);
  const [length, setLength] = useState(slot.ad.durationSeconds);
  const [blocked, setBlocked] = useState(false);
  const [sound, setSound] = useState(!muted);
  const done = useRef(false);
  // The view counts (and the business pays) once the ad played 5 seconds, or to the end of a shorter ad.
  const viewed = useRef(false);
  const seen = (time: number) => {
    if (viewed.current || time < Math.min(5, Math.max(1, length - 0.5))) return;
    viewed.current = true;
    void imp.current?.then((id) => { if (id) void post(`/ads/impressions/${id}/events`, { type: 'VIEW', ms: Math.round(time * 1000) }); });
  };
  const finish = (type: 'COMPLETE' | 'SKIP') => {
    if (done.current) return;
    done.current = true;
    void imp.current?.then((id) => { if (id) void post(`/ads/impressions/${id}/events`, { type, ms: Math.round((el.current?.currentTime ?? 0) * 1000) }); });
    onDone();
  };
  const visit = () => { el.current?.pause(); void imp.current?.then((id) => { if (id) void post(`/ads/impressions/${id}/events`, { type: 'CLICK', ms: Math.round(t * 1000) }); }); };

  useEffect(() => {
    const v = el.current!;
    const src = slot.ad.playbackUrl;
    if (!src) { onDone(); return; }
    let h: Hls | null = null; let cancelled = false;
    v.muted = muted;
    if (v.canPlayType('application/vnd.apple.mpegurl') && !/Chrome|Firefox|Edg/.test(navigator.userAgent)) v.src = src;
    else import('hls.js').then(({ default: H }) => {
      if (cancelled) return;
      if (!H.isSupported()) { onDone(); return; }
      h = new H({ capLevelToPlayerSize: true, maxBufferLength: 20, startFragPrefetch: true, ...hlsSettings('short') });
      h.on(H.Events.ERROR, (_e, d) => { if (d.fatal) finish('SKIP'); });
      // An ad lasts seconds, too short for the player to climb from the lowest quality: on a good connection it
      // starts at 720p (or the best below it), then adapts as usual. Weak connections keep starting low.
      if (!weakConnection()) h.on(H.Events.MANIFEST_PARSED, (_e, d) => {
        const sharp = d.levels.reduce((best, l, i) => (Math.min(l.width, l.height) <= 720 && (best < 0 || l.bitrate > d.levels[best].bitrate) ? i : best), -1);
        if (sharp >= 0 && h) h.startLevel = sharp;
      });
      h.loadSource(src); h.attachMedia(v);
    });
    v.play().catch(() => { v.muted = true; setSound(false); v.play().catch(() => setBlocked(true)); });
    // An ad that cannot start within 8 seconds is dropped, so the video is never held up.
    const guard = setTimeout(() => { if (!v.currentTime) finish('SKIP'); }, 8000);
    return () => { cancelled = true; clearTimeout(guard); h?.destroy(); v.removeAttribute('src'); v.load(); };
  }, [slot]); // eslint-disable-line react-hooks/exhaustive-deps

  const left = Math.max(0, Math.ceil(slot.ad.skipAfterSeconds - t));
  const remaining = Math.max(0, Math.ceil(length - t));
  const progress = length > 0 ? Math.min(100, (t / length) * 100) : 0;
  // The action bar docks under the player (#ad-dock, on the watch page) so it never covers the ad; in full screen, or
  // where there is no dock, it sits at the bottom of the ad instead.
  const [dock, setDock] = useState<HTMLElement | null>(null);
  useEffect(() => {
    const pick = () => setDock(document.fullscreenElement ? null : document.getElementById('ad-dock'));
    pick(); document.addEventListener('fullscreenchange', pick);
    return () => document.removeEventListener('fullscreenchange', pick);
  }, []);

  return (
    <div className="absolute inset-0 z-30 bg-black text-white" role="region" aria-label={`Sponsored: ${slot.ad.businessName}`}>
      <video ref={el} playsInline className="h-full w-full" poster={slot.ad.thumbnailUrl ?? undefined}
        onPlaying={() => { if (!imp.current) imp.current = post('/ads/impressions', { campaignId: slot.ad.campaignId, videoId }).then((r) => r.json()).then((j) => j.impressionId ?? null).catch(() => null); }}
        onLoadedMetadata={(e) => { if (Number.isFinite(e.currentTarget.duration)) setLength(e.currentTarget.duration); }}
        onTimeUpdate={(e) => { setT(e.currentTarget.currentTime); seen(e.currentTarget.currentTime); }} onEnded={() => finish('COMPLETE')}
        onClick={() => { const v = el.current; if (v) { if (v.paused) void v.play().catch(() => undefined); else v.pause(); } }} />
      {blocked && <button type="button" onClick={() => { el.current?.play().then(() => setBlocked(false)).catch(() => undefined); }} className="absolute inset-0 grid place-items-center bg-black/40 text-[16px] font-bold">Tap to play</button>}

      {/* Sound: ads start muted where the browser insists; one tap turns the sound on. */}
      <button type="button" onClick={() => { const v = el.current; if (v) { v.muted = !v.muted; setSound(!v.muted); } }} aria-label={sound ? 'Mute ad' : 'Turn ad sound on'}
        className="absolute right-3 top-3 grid h-9 w-9 place-items-center rounded-full bg-black/55 hover:bg-black/75 sm:right-4 sm:top-4">{sound ? <Icon.VolumeHigh size={20} /> : <Icon.VolumeOff size={20} />}</button>


      {/* Top-left: who is advertising, small, so the ad itself stays clear. */}
      <div className="pointer-events-none absolute left-3 top-3 flex max-w-[calc(100%-5rem)] items-center gap-2 rounded-full bg-black/55 py-1 pl-1 pr-3 backdrop-blur-sm sm:left-4 sm:top-4">
        <AdAvatar ad={slot.ad} size={26} />
        <span className="truncate text-[12.5px] font-semibold">{slot.ad.advertiser?.name ?? slot.ad.businessName}</span>
        <span className="rounded bg-[#e8b04a] px-1 text-[9.5px] font-extrabold uppercase tracking-wide text-[#2a1a02]">Ad</span>
        <span className="text-[12px] tabular-nums text-white/80">{clock(remaining)}</span>
      </div>

      {/* Bottom-right: a countdown, then "Skip". */}
      <div className={`absolute right-0 ${dock ? 'bottom-4 sm:bottom-5' : 'bottom-[4.5rem]'}`}>
        {left > 0
          ? <span className="flex h-9 items-center rounded-l-md bg-black/65 px-3 text-[12.5px] sm:h-10 sm:px-4 sm:text-[13px] font-semibold tabular-nums text-white/90" aria-live="polite">Skip in {left}</span>
          : <button type="button" onClick={() => finish('SKIP')} className="flex h-9 items-center gap-1.5 rounded-l-md border border-r-0 border-white/40 bg-black/70 px-3 text-[13px] sm:h-10 sm:px-4 sm:text-[14px] font-semibold hover:bg-black/90">Skip <span aria-hidden className="text-[16px]">›|</span></button>}
      </div>

      {dock ? createPortal(<AdActionBar ad={slot.ad} onAction={visit} />, dock) : <div className="absolute inset-x-0 bottom-1"><AdActionBar ad={slot.ad} onAction={visit} overlay /></div>}

      {/* A thin yellow bar shows how much of the ad is left. */}
      <div className="absolute inset-x-0 bottom-0 h-1 bg-white/20" aria-hidden><div className="h-full bg-[#e8b04a] transition-[width] duration-200 ease-linear" style={{ width: `${progress}%` }} /></div>
    </div>
  );
}
