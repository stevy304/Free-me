'use client';

import { useEffect, useRef, useState } from 'react';

/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * A Google AdSense display ad under the video, clearly labelled. It shows only when AdSense is set up (ADSENSE_CLIENT and
 * ADSENSE_SLOT_WATCH) and the server says this viewer and video may have ads: no banner for Plus members, for videos made
 * for children, or on videos whose creator is not monetised. Ads are not personalised.
 */
export function SponsoredBanner({ client, slot, videoId }: { client: string; slot: string; videoId: string }) {
  const [show, setShow] = useState(false);
  const pushed = useRef(false);
  useEffect(() => {
    let off = false;
    fetch(`/api/videos/${videoId}/ads`, { credentials: 'same-origin' }).then((r) => (r.ok ? r.json() : null)).then((j) => {
      if (off || !j?.banner || !j.slots?.length) return; // the same eligibility as the video ads
      setShow(true);
    }).catch(() => undefined);
    return () => { off = true; };
  }, [videoId]);
  useEffect(() => {
    if (!show || pushed.current) return;
    pushed.current = true;
    const w = window as any;
    w.adsbygoogle = w.adsbygoogle || [];
    w.adsbygoogle.requestNonPersonalizedAds = 1;
    if (!document.querySelector('script[data-adsense]')) {
      const s = document.createElement('script');
      s.async = true; s.crossOrigin = 'anonymous'; s.dataset.adsense = '1';
      s.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(client)}`;
      document.head.appendChild(s);
    }
    try { w.adsbygoogle.push({}); } catch { /* blocked or already filled */ }
  }, [show, client]);
  if (!show) return null;
  return (
    <aside aria-label="Advertisement" className="mx-auto my-6 w-full max-w-[970px] px-4">
      <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-muted">Advertisement</p>
      <ins className="adsbygoogle block min-h-[90px] w-full overflow-hidden rounded-xl bg-surface" style={{ display: 'block' }}
        data-ad-client={client} data-ad-slot={slot} data-ad-format="auto" data-full-width-responsive="true" data-npa="1" />
    </aside>
  );
}
