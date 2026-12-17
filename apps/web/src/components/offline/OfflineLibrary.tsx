'use client';

import type Hls from 'hls.js';
import { useEffect, useRef, useState } from 'react';
import * as Icon from '@/components/icons';
import { api } from '@/lib/client-api';
import { lastChecked, markChecked, mb, OFFLINE_DAYS, offlineUnlocked, removeOffline, savedVideos, type SavedVideo } from '@/lib/offline';

const clock = (s: number) => { const t = Math.round(s); const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60); return h ? `${h}:${String(m).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}` : `${m}:${String(t % 60).padStart(2, '0')}`; };

/** Plays a saved video from this device (the service worker answers every file from the offline cache). */
function OfflinePlayer({ v, onClose }: { v: SavedVideo; onClose: () => void }) {
  const el = useRef<HTMLVideoElement>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    const video = el.current!;
    let hls: Hls | null = null; let off = false;
    const key = `gp:offline:pos:${v.id}`;
    const resume = () => { try { const p = Number(localStorage.getItem(key) || 0); if (p > 5 && p < v.durationSeconds - 10) video.currentTime = p; } catch { /* blocked */ } };
    const save = () => { try { localStorage.setItem(key, String(Math.floor(video.currentTime))); } catch { /* blocked */ } };
    video.addEventListener('loadedmetadata', resume, { once: true });
    video.addEventListener('timeupdate', save);
    if (video.canPlayType('application/vnd.apple.mpegurl') && !/Chrome|Firefox|Edg/.test(navigator.userAgent)) { video.src = v.master; void video.play().catch(() => undefined); }
    else import('hls.js').then(({ default: H }) => {
      if (off) return;
      if (!H.isSupported()) { setErr('This browser cannot play saved videos.'); return; }
      hls = new H({ maxBufferLength: 60 });
      hls.on(H.Events.ERROR, (_, d) => { if (d.fatal) setErr('This saved video could not be played. Remove it and save it again.'); });
      hls.loadSource(v.master); hls.attachMedia(video);
      void video.play().catch(() => undefined);
    }).catch(() => setErr('Open this page once with a connection, then saved videos play offline.'));
    return () => { off = true; video.removeEventListener('timeupdate', save); hls?.destroy(); };
  }, [v]);
  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-black" role="dialog" aria-label={v.title}>
      <div className="flex items-center gap-3 p-3 text-white">
        <button type="button" onClick={onClose} aria-label="Close" className="grid h-10 w-10 place-items-center rounded-full hover:bg-white/15"><Icon.ArrowLeft size={22} /></button>
        <div className="min-w-0"><p className="truncate font-semibold">{v.title}</p><p className="truncate text-[13px] text-white/70">{v.channel.name} · {v.height}p · saved on this device</p></div>
      </div>
      <video ref={el} controls playsInline className="min-h-0 w-full flex-1" />
      {err && <p className="p-4 text-center text-[14px] text-amber-200">{err}</p>}
    </div>
  );
}

/**
 * The offline library: videos a paid member saved from their Trail, playable with no connection. With a connection,
 * the plan is checked again (that keeps the videos playable for another 30 days).
 */
export function OfflineLibrary() {
  const [items, setItems] = useState<SavedVideo[] | null>(null);
  const [online, setOnline] = useState(true);
  const [paid, setPaid] = useState<boolean | null>(null);
  const [unlocked, setUnlocked] = useState(true);
  const [playing, setPlaying] = useState<SavedVideo | null>(null);
  useEffect(() => {
    setItems(savedVideos()); setUnlocked(offlineUnlocked());
    const on = () => setOnline(navigator.onLine);
    on(); window.addEventListener('online', on); window.addEventListener('offline', on);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', on); };
  }, []);
  useEffect(() => {
    if (!online) return;
    api<{ plans: { plus: { active: boolean } } }>('/billing/me').then((r) => {
      setPaid(r.plans.plus.active);
      if (r.plans.plus.active) { markChecked(); setUnlocked(true); } else setUnlocked(false);
    }).catch(() => undefined);
    void import('hls.js').catch(() => undefined); // keep the player's code for when there is no connection
  }, [online]);
  if (!items) return null;
  const total = items.reduce((n, v) => n + v.bytes, 0);
  const remove = async (id: string) => { await removeOffline(id); setItems(savedVideos()); };
  const days = Math.max(0, OFFLINE_DAYS - Math.floor((Date.now() - lastChecked()) / 86_400_000));

  return (
    <section aria-labelledby="saved" className="mx-auto w-full max-w-[900px] px-4 pb-16">
      {!online && (
        <div className="mb-6 flex items-center gap-4 rounded-3xl border border-line bg-elevated p-4">
          <img src="/free-me.svg" alt="" width={44} height={44} />
          <div className="min-w-0 flex-1"><h1 className="font-display text-[20px] font-extrabold">You are offline</h1><p className="text-[14px] text-muted">New videos need a connection. Your saved videos below play without one.</p></div>
          <a href="/" className="flex h-10 shrink-0 items-center rounded-2xl bg-brand px-4 text-[14px] font-bold text-on-brand">Try again</a>
        </div>
      )}
      <div className="flex flex-wrap items-end justify-between gap-2">
        <h2 id="saved" className="flex items-center gap-2 font-display text-[22px] font-extrabold"><Icon.Download size={22} />Saved for offline</h2>
        {items.length > 0 && <p className="text-[13px] text-muted">{items.length} {items.length === 1 ? 'video' : 'videos'} · {mb(total)} on this device</p>}
      </div>
      {!unlocked && items.length > 0 && (
        <div className="mt-3 rounded-2xl border border-amber-400/40 bg-amber-400/10 p-4 text-[14px]">
          {paid === false
            ? <>Offline videos come with Plus, Family and Premium. <a href="/plans" className="font-semibold text-brand underline">Renew your plan</a> to watch them again.</>
            : <>Connect to the internet once so Getplay can check your plan; your saved videos then play for another {OFFLINE_DAYS} days.</>}
        </div>
      )}
      {items.length === 0 ? (
        <div className="mt-4 rounded-3xl border border-dashed border-line p-6 text-center text-[14px] text-muted">
          <p>Nothing saved yet. With Plus, Family or Premium, open your <a href="/trail" className="font-semibold text-brand">Trail</a> and tap <strong>Save</strong> on a video to watch it without data.</p>
        </div>
      ) : (
        <ul className="mt-4 space-y-3">
          {items.map((v) => (
            <li key={v.id} className="flex items-center gap-3 rounded-2xl border border-line bg-elevated p-2.5">
              <button type="button" disabled={!unlocked} onClick={() => setPlaying(v)} className="relative aspect-video w-[140px] shrink-0 overflow-hidden rounded-xl bg-surface disabled:opacity-50 sm:w-[180px]" aria-label={`Play ${v.title}`}>
                {v.thumbnail && <img src={v.thumbnail} alt="" className="h-full w-full object-cover" />}
                <span className="absolute inset-0 grid place-items-center"><span className="grid h-10 w-10 place-items-center rounded-full bg-black/60 text-white">{unlocked ? <Icon.Play size={20} /> : <Icon.Lock size={18} />}</span></span>
                <span className="absolute bottom-1.5 right-1.5 rounded bg-black/75 px-1 text-[11px] font-semibold text-white">{clock(v.durationSeconds)}</span>
              </button>
              <div className="min-w-0 flex-1">
                <p className="line-clamp-2 font-semibold leading-snug">{v.title}</p>
                <p className="truncate text-[13px] text-muted">{v.channel.name}</p>
                <p className="text-[12px] text-muted">{v.height}p · {mb(v.bytes)}</p>
              </div>
              <button type="button" onClick={() => void remove(v.id)} aria-label={`Remove ${v.title} from this device`} className="grid h-10 w-10 shrink-0 place-items-center rounded-full hover:bg-surface"><Icon.Trash size={18} /></button>
            </li>
          ))}
        </ul>
      )}
      {unlocked && items.length > 0 && <p className="mt-3 text-[12px] text-muted">Playable offline for {days} more {days === 1 ? 'day' : 'days'}; connecting renews this.</p>}
      {playing && <OfflinePlayer v={playing} onClose={() => setPlaying(null)} />}
    </section>
  );
}
