'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import * as Icon from '@/components/icons';
import { isSaved, mb, offlineQualities, offlineSupported, removeOffline, saveOffline, type OfflineQuality } from '@/lib/offline';
import type { VideoCardData } from '@/lib/types';

/**
 * Save a Trail video to this device (Plus, Family and Premium). The member picks a quality, seeing about how much
 * room it takes; a ring shows the download. Others see what the plan gives and a way to upgrade.
 */
export function SaveOffline({ v, paid }: { v: VideoCardData; paid: boolean | null }) {
  const [saved, setSaved] = useState(false);
  const [open, setOpen] = useState(false);
  const [qualities, setQualities] = useState<OfflineQuality[] | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { setSaved(isSaved(v.id)); }, [v.id]);
  useEffect(() => () => abort.current?.abort(), []);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', away); return () => document.removeEventListener('mousedown', away);
  }, [open]);
  if (v.isShort || v.membersOnly || !v.playbackUrl) return null;

  const show = async () => {
    setOpen((x) => !x); setError(null);
    if (paid && !qualities && offlineSupported()) {
      try { setQualities(await offlineQualities(v.playbackUrl!, v.durationSeconds)); } catch (e) { setError((e as Error).message); }
    }
  };
  const start = async (height: number) => {
    setOpen(false); setError(null); setProgress(0);
    abort.current = new AbortController();
    try { await saveOffline({ ...v, playbackUrl: v.playbackUrl! }, height, setProgress, abort.current.signal); setSaved(true); }
    catch (e) { if ((e as Error).name !== 'AbortError') setError((e as Error).message); }
    finally { setProgress(null); abort.current = null; }
  };
  const label = progress !== null ? `Saving ${Math.round(progress * 100)}%` : saved ? 'Saved' : 'Save';

  return (
    <div ref={box} className="relative">
      <button type="button" aria-expanded={open} aria-label={`${label}: ${v.title}`} title={saved ? 'Saved for offline' : 'Save for offline'}
        onClick={() => (progress !== null ? abort.current?.abort() : saved ? setOpen((x) => !x) : void show())}
        className={`flex h-10 items-center gap-1.5 rounded-full px-3 text-[13px] font-semibold ${saved ? 'text-brand' : ''} hover:bg-surface`}>
        {progress !== null
          ? <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden><circle cx="10" cy="10" r="8" fill="none" stroke="currentColor" strokeOpacity=".2" strokeWidth="2.5" /><circle cx="10" cy="10" r="8" fill="none" stroke="currentColor" strokeWidth="2.5" strokeDasharray={`${progress * 50.3} 50.3`} transform="rotate(-90 10 10)" strokeLinecap="round" /></svg>
          : saved ? <Icon.CheckCircle size={20} /> : <Icon.Download size={20} />}
        <span className="hidden sm:inline">{label}</span>
      </button>
      {open && (
        <div role="menu" className="absolute right-0 top-11 z-20 w-[260px] rounded-2xl border border-line bg-elevated p-2 shadow-xl">
          {saved ? (
            <>
              <Link href="/offline" role="menuitem" className="flex items-center gap-2 rounded-xl px-3 py-2 text-[14px] hover:bg-surface"><Icon.Play size={18} />Open saved videos</Link>
              <button type="button" role="menuitem" onClick={() => { void removeOffline(v.id).then(() => setSaved(false)); setOpen(false); }} className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-[14px] hover:bg-surface"><Icon.Trash size={18} />Remove from this device</button>
            </>
          ) : paid === false ? (
            <div className="p-2 text-[14px]">
              <p className="font-semibold">Watch without data</p>
              <p className="mt-1 text-muted">Save videos from your Trail and watch them offline with Plus, Family or Premium.</p>
              <Link href="/plans" className="mt-3 flex h-9 items-center justify-center rounded-xl bg-brand text-[14px] font-bold text-on-brand">See plans</Link>
            </div>
          ) : !offlineSupported() ? (
            <p className="p-2 text-[14px] text-muted">This browser cannot keep videos offline. Use Chrome, Edge or the Getplay app.</p>
          ) : (
            <>
              <p className="px-3 pb-1 pt-1 text-[12px] font-semibold uppercase tracking-wide text-muted">Save in</p>
              {!qualities && !error && <p className="flex items-center gap-2 px-3 py-2 text-[14px] text-muted"><Icon.Spinner size={16} className="animate-spin" />Checking sizes…</p>}
              {qualities?.map((q) => (
                <button key={q.height} type="button" role="menuitem" onClick={() => void start(q.height)} className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-[14px] hover:bg-surface">
                  <span className="font-semibold">{q.height}p{q.height >= 720 ? ' HD' : q.height <= 360 ? ' · data saver' : ''}</span><span className="text-muted">≈ {mb(q.estimateBytes)}</span>
                </button>
              ))}
            </>
          )}
          {error && <p className="px-3 py-2 text-[13px] text-danger">{error}</p>}
        </div>
      )}
      {error && !open && <p role="alert" className="absolute right-0 top-11 z-10 w-[220px] rounded-xl bg-elevated p-2 text-[12px] text-danger shadow">{error}</p>}
    </div>
  );
}
