'use client';

import { useEffect, useRef } from 'react';

/** Google's IMA SDK for the web: plays Google video ads inside our own page, with Google's own skip and "Learn more" controls. */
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
  // Free Me does not follow people around: ads are not personalised unless a consent choice is added later.
  u.searchParams.set('npa', '1');
  return u.toString();
}

/**
 * One Google ad over the player (before the video, or part-way through). If Google has no ad, the SDK is blocked, or
 * the ad cannot start in time, it ends at once and the video carries on.
 */
export function GoogleAdBreak({ tagUrl, muted, onDone }: { tagUrl: string; muted: boolean; onDone: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const finished = useRef(false);

  useEffect(() => {
    let manager: any = null; let loader: any = null; let started = false; let gone = false;
    const finish = () => { if (finished.current) return; finished.current = true; onDone(); };
    const guard = setTimeout(() => { if (!started) finish(); }, START_WITHIN_MS);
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
        manager = e.getAdsManager(document.createElement('video'));
        const T = ima.AdEvent.Type;
        manager.addEventListener(ima.AdErrorEvent.Type.AD_ERROR, finish);
        manager.addEventListener(T.STARTED, () => { started = true; clearTimeout(guard); });
        for (const t of [T.ALL_ADS_COMPLETED, T.SKIPPED, T.USER_CLOSE]) manager.addEventListener(t, finish);
        try { manager.init(box.current!.clientWidth, box.current!.clientHeight, ima.ViewMode.NORMAL); manager.setVolume(muted ? 0 : 1); manager.start(); } catch { finish(); }
      });
      loader.addEventListener(ima.AdErrorEvent.Type.AD_ERROR, finish);
      const req = new ima.AdsRequest();
      req.adTagUrl = adTagFor(tagUrl, window.location.href, muted);
      req.linearAdSlotWidth = box.current.clientWidth; req.linearAdSlotHeight = box.current.clientHeight;
      req.setAdWillAutoPlay(true); req.setAdWillPlayMuted(muted);
      loader.requestAds(req);
    }).catch(finish);

    window.addEventListener('resize', resize);
    return () => { gone = true; clearTimeout(guard); window.removeEventListener('resize', resize); try { manager?.destroy(); loader?.destroy(); } catch { /* already gone */ } };
  }, [tagUrl]); // eslint-disable-line react-hooks/exhaustive-deps

  return <div ref={box} className="absolute inset-0 z-30 bg-black" role="region" aria-label="Advertisement" />;
}
