'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import * as Icon from '@/components/icons';

/**
 * Ads from ad networks (Google Ad Manager, Adsterra, InMobi, audio networks, any VAST tag), all played the same way
 * with Google's IMA SDK inside our own player: the network's own skip and "Learn more", and for audio ads a calm
 * card saying the podcast goes on after it.
 */
const IMA_SRC = 'https://imasdk.googleapis.com/js/sdkloader/ima3.js';
/** Give up on an ad that has not started by then, so the video is never held up. */
const START_WITHIN_MS = 8000;

/* eslint-disable @typescript-eslint/no-explicit-any */
let loading: Promise<any> | null = null;
function loadIma(): Promise<any> {
  const ready = (window as any).google?.ima;
  if (ready) return Promise.resolve(ready);
  loading ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = IMA_SRC; s.async = true;
    s.onload = () => ((window as any).google?.ima ? resolve((window as any).google.ima) : reject(new Error('IMA missing')));
    s.onerror = () => { loading = null; reject(new Error('IMA blocked')); }; // an ad blocker, or no connection
    document.head.appendChild(s);
  });
  return loading;
}

/** The tag from Google with what Google asks every publisher to add: the page address, a fresh correlator, and no personal ads. */
export function adTagFor(tagUrl: string, pageUrl: string, muted: boolean): string {
  const u = new URL(tagUrl);
  u.searchParams.set('description_url', pageUrl);
  u.searchParams.set('correlator', String(Math.floor(Math.random() * 1e12)));
  u.searchParams.set('vpmute', muted ? '1' : '0');
  u.searchParams.set('vpa', 'auto');
  u.searchParams.set('plcmt', '1'); // instream
  // Getplay does not follow people around: ads are not personalised unless a consent choice is added later.
  u.searchParams.set('npa', '1');
  return u.toString();
}

export interface NetworkTag { id: string; format: 'video' | 'audio'; url: string }

/** At most one network ad every 4 minutes for a viewer, however many videos they open: ads stay rare enough to accept. */
const GAP_MS = 4 * 60_000;
const LAST = 'gp:lastNetworkAd';
function recent(): boolean { try { return Date.now() - Number(sessionStorage.getItem(LAST) ?? 0) < GAP_MS; } catch { return false; } }
function remember() { try { sessionStorage.setItem(LAST, String(Date.now())); } catch { /* private mode */ } }

/**
 * One ad break from the networks (before the video, or part-way through). Video networks while watching, audio
 * networks for podcasts and "Sound only". Networks are asked in the admin's order; the first ad that starts plays.
 * No ad, a blocked SDK, a slow network, or an ad shortly before: the break ends at once and the video carries on.
 */
export function GoogleAdBreak({ networks, audio, muted, onDone }: { networks: NetworkTag[]; audio: boolean; muted: boolean; onDone: () => void }) {
  const [list] = useState(() => (recent() ? [] : networks.filter((n) => n.format === (audio ? 'audio' : 'video'))));
  const [i, setI] = useState(0);
  const next = useCallback(() => setI((n) => n + 1), []);
  const cur = list[i];
  useEffect(() => { if (!cur) onDone(); }, [cur]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!cur) return null;
  return <OneNetwork key={i} tag={cur} muted={muted} onDone={onDone} onNoAd={next} />;
}

/** Tells the server a network started an ad (counted per day for the admin's earnings estimate). */
function counted(network: string) {
  try { void fetch('/api/ads/network-started', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ network }), keepalive: true, credentials: 'same-origin' }).catch(() => undefined); } catch { /* never in the way of the ad */ }
}

const isGoogle = (url: string) => { try { return /(^|\.)doubleclick\.net$/.test(new URL(url).hostname); } catch { return false; } };
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.max(0, Math.round(s)) % 60).padStart(2, '0')}`;

function OneNetwork({ tag, muted, onDone, onNoAd }: { tag: NetworkTag; muted: boolean; onDone: () => void; onNoAd: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const finished = useRef(false);
  const [playing, setPlaying] = useState(false);
  const [left, setLeft] = useState<number | null>(null);
  const audio = tag.format === 'audio';

  useEffect(() => {
    let manager: any = null; let loader: any = null; let started = false; let gone = false; let tick: ReturnType<typeof setInterval> | undefined;
    const finish = () => { if (finished.current) return; finished.current = true; onDone(); };
    // Nothing played yet (no ad, an error, too slow): the next network may try. Once an ad played, the break is over.
    const fail = () => { if (finished.current) return; finished.current = true; if (started) onDone(); else onNoAd(); };
    const guard = setTimeout(() => { if (!started) fail(); }, START_WITHIN_MS);
    const resize = () => { if (manager && box.current) manager.resize(box.current.clientWidth, box.current.clientHeight, (window as any).google.ima.ViewMode.NORMAL); };

    loadIma().then((ima) => {
      if (gone || !box.current) return;
      ima.settings.setNumRedirects(4);
      ima.settings.setLocale(document.documentElement.lang || 'en');
      const container = new ima.AdDisplayContainer(box.current);
      container.initialize();
      loader = new ima.AdsLoader(container);
      loader.addEventListener(ima.AdsManagerLoadedEvent.Type.ADS_MANAGER_LOADED, (e: any) => {
        if (gone) return;
        const rendering = new ima.AdsRenderingSettings();
        rendering.restoreCustomPlaybackStateOnAdBreakComplete = true;
        rendering.uiElements = [ima.UiElements.AD_ATTRIBUTION, ima.UiElements.COUNTDOWN];
        manager = e.getAdsManager(document.createElement('video'), rendering);
        const T = ima.AdEvent.Type;
        manager.addEventListener(ima.AdErrorEvent.Type.AD_ERROR, fail);
        manager.addEventListener(T.STARTED, () => {
          if (!started) { counted(tag.id); remember(); }
          started = true; clearTimeout(guard); setPlaying(true);
          clearInterval(tick); tick = setInterval(() => { try { const r = manager.getRemainingTime(); if (r >= 0) setLeft(r); } catch { /* ended */ } }, 500);
        });
        for (const t of [T.ALL_ADS_COMPLETED, T.SKIPPED, T.USER_CLOSE]) manager.addEventListener(t, finish);
        try { manager.init(box.current!.clientWidth, box.current!.clientHeight, ima.ViewMode.NORMAL); manager.setVolume(muted ? 0 : 1); manager.start(); } catch { fail(); }
      });
      loader.addEventListener(ima.AdErrorEvent.Type.AD_ERROR, fail);
      const req = new ima.AdsRequest();
      // Google's tags get the page address, a correlator and "no personalised ads"; other networks' tags go as given.
      req.adTagUrl = isGoogle(tag.url) ? adTagFor(tag.url, window.location.href, muted) : tag.url;
      req.linearAdSlotWidth = box.current.clientWidth; req.linearAdSlotHeight = box.current.clientHeight;
      req.setAdWillAutoPlay(true); req.setAdWillPlayMuted(muted);
      loader.requestAds(req);
    }).catch(fail);

    window.addEventListener('resize', resize);
    return () => { gone = true; clearTimeout(guard); clearInterval(tick); window.removeEventListener('resize', resize); try { manager?.destroy(); loader?.destroy(); } catch { /* already gone */ } };
  }, [tag.url]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className={`absolute inset-0 z-30 bg-black transition-opacity duration-300 ${playing ? 'opacity-100' : 'opacity-0'}`} role="region" aria-label="Advertisement">
      {audio && (
        // An audio ad has no picture: a calm card instead of a black frame.
        <div className="pointer-events-none absolute inset-0 grid place-items-center bg-gradient-to-br from-[#1b1714] to-[#0d0b0a] p-6 text-center text-white">
          <div>
            <span className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-white/10"><Icon.VolumeHigh size={26} /></span>
            <p className="mt-3 text-[12px] font-semibold uppercase tracking-[0.12em] text-white/60">Sponsored</p>
            <p className="mt-1 text-[15px] text-white/85">{left !== null ? `Back to your podcast in ${clock(left)}` : 'Back to your podcast after this'}</p>
          </div>
        </div>
      )}
      <div ref={box} className={`absolute inset-0 ${audio ? 'opacity-0' : ''}`} />
    </div>
  );
}
