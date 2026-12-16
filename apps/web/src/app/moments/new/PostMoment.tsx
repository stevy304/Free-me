'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import * as Icon from '@/components/icons';
import { api } from '@/lib/client-api';
import { VideoUpload, type UploadSnapshot } from '@/lib/uploader';

/** What makes a Moment (the API checks it again when it processes the file): any shape, at least 240 pixels on the shorter side, 1 second to 3 minutes. */
const MOMENT_MAX_SECONDS = 180;
/** The smallest Moment: 240 pixels on the shorter side (any shape), and 1 second. */
const MOMENT_MIN_SIDE = 240;
const MOMENT_MIN_SECONDS = 1;

type Picked = { file: File; url: string; seconds: number; width: number; height: number };

/** Reads a chosen file's length and size in the browser, before anything is uploaded. */
function inspect(file: File): Promise<Picked> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const v = document.createElement('video');
    v.preload = 'metadata'; v.muted = true;
    v.onloadedmetadata = () => resolve({ file, url, seconds: v.duration, width: v.videoWidth, height: v.videoHeight });
    v.onerror = () => { URL.revokeObjectURL(url); reject(new Error('This file could not be read as a video.')); };
    v.src = url;
  });
}

/**
 * Posting a Moment, free for every Space: choose a video of any shape up to 3 minutes (checked before uploading), add a
 * caption, upload (resumable, in parts) and publish. Longer videos need an upgrade, an invitation or an approved
 * application; creators who have one are pointed to Creator Hub for those.
 */
export function PostMoment({ creator }: { creator: boolean }) {
  const [picked, setPicked] = useState<Picked | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [caption, setCaption] = useState('');
  const [snap, setSnap] = useState<UploadSnapshot | null>(null);
  const [posted, setPosted] = useState(false);
  const upload = useRef<VideoUpload | null>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => () => { if (picked) URL.revokeObjectURL(picked.url); }, [picked]);

  // Once the file is stored, it is published with its caption.
  useEffect(() => {
    if (snap?.state !== 'done' || !snap.videoId || posted) return;
    const text = caption.trim();
    const title = (text.split('\n')[0] || picked?.file.name.replace(/\.[^.]+$/, '') || 'My Moment').slice(0, 100);
    api(`/hub/videos/${snap.videoId}`, { method: 'PATCH', body: { title, description: text, visibility: 'PUBLIC' } })
      .then(() => { setPosted(true); upload.current = null; })
      .catch((e: unknown) => setProblem(e instanceof Error ? e.message : 'The Moment was uploaded but could not be published.'));
  }, [snap?.state]); // eslint-disable-line react-hooks/exhaustive-deps

  const choose = async (file: File | undefined) => {
    if (!file) return;
    setProblem(null);
    try {
      const p = await inspect(file);
      // Any shape (vertical, square or landscape) and any resolution above the minimum.
      if (p.width && p.height && Math.min(p.width, p.height) < MOMENT_MIN_SIDE) { URL.revokeObjectURL(p.url); setProblem(`This video is too small (${p.width}×${p.height}). A Moment needs at least ${MOMENT_MIN_SIDE} pixels on its shorter side.`); return; }
      if (p.seconds < MOMENT_MIN_SECONDS) { URL.revokeObjectURL(p.url); setProblem('This video is too short. A Moment is at least 1 second long.'); return; }
      if (p.seconds > MOMENT_MAX_SECONDS + 0.5) { URL.revokeObjectURL(p.url); setProblem(`This video is ${Math.floor(p.seconds / 60)} min ${Math.round(p.seconds % 60)} s long. A Moment is at most 3 minutes${creator ? ': post longer videos from Creator Hub.' : ': trim it and try again.'}`); return; }
      setPicked(p);
    } catch (e) { setProblem((e as Error).message); }
  };
  const post = () => {
    if (!picked) return;
    setProblem(null);
    const u = new VideoUpload(picked.file, setSnap, { compress: false, moment: true });
    upload.current = u; void u.start();
  };
  const cancel = () => { void upload.current?.cancel(); upload.current = null; setSnap(null); };

  const percent = snap && snap.total ? Math.round((snap.sent / snap.total) * 100) : 0;
  const busy = !!snap && snap.state !== 'error' && snap.state !== 'cancelled';
  const primary = 'facet-sm flex h-12 w-full items-center justify-center gap-2 bg-brand font-semibold text-on-brand hover:bg-brand-strong disabled:opacity-50';

  return (
    <main className="mx-auto max-w-lg px-4 py-8">
      <h1 className="font-display text-[26px] font-bold">{posted ? 'Your Moment is posted' : 'Post a Moment'}</h1>

      {posted ? (
        <>
          <p className="mt-3 text-[15px]">It shows in Moments as soon as it is ready, usually within a minute or two.</p>
          <div className="mt-6 flex gap-3">
            <Link href="/moments" className={primary}>Open Moments</Link>
            <button type="button" onClick={() => { setPosted(false); setPicked(null); setCaption(''); setSnap(null); }} className="h-12 flex-1 rounded-xl border border-line font-semibold hover:bg-surface">Post another</button>
          </div>
        </>
      ) : !picked ? (
        <>
          <p className="mt-3 text-[15px]">Moments are free for every Space. Choose a video that is:</p>
          <ul className="mt-4 space-y-2 text-[15px]">
            <li><b>Any shape</b>: vertical, square or landscape (vertical fills the screen best)</li>
            <li><b>At least 240 pixels</b> on its shorter side</li>
            <li><b>Up to 3 minutes</b> long</li>
          </ul>
          <input ref={input} type="file" accept="video/*" className="sr-only" aria-label="Choose a video" onChange={(e) => { void choose(e.target.files?.[0]); e.target.value = ''; }} />
          {problem && <p role="alert" className="mt-4 rounded-xl bg-danger/10 p-3 text-[14px] font-semibold text-danger">{problem}</p>}
          <button type="button" onClick={() => input.current?.click()} className={`${primary} mt-6`}><Icon.Plus size={20} />Choose a video</button>
          <p className="mt-6 text-[14px] text-muted">
            {creator
              ? <>Longer videos: <Link href="/hub" className="text-brand underline">Creator Hub</Link>.</>
              : <>Longer videos need an <Link href="/premium" className="text-brand underline">upgrade</Link>, an invitation, or an <Link href="/apply" className="text-brand underline">approved application</Link> for free uploads.</>}
          </p>
        </>
      ) : (
        <>
          <div className="mt-5 flex gap-4">
            <video src={picked.url} muted playsInline loop autoPlay className="aspect-[9/16] w-32 shrink-0 rounded-xl bg-black object-contain" aria-label="Your Moment" />
            <div className="min-w-0 flex-1">
              <p className="text-[13px] text-muted">{Math.floor(picked.seconds / 60)}:{String(Math.round(picked.seconds % 60)).padStart(2, '0')} · {picked.width > picked.height ? 'landscape' : picked.width === picked.height ? 'square' : 'vertical'} · a Moment</p>
              <label className="mt-2 block text-[13px] font-semibold" htmlFor="moment-caption">Caption</label>
              <textarea id="moment-caption" rows={5} maxLength={2000} value={caption} onChange={(e) => setCaption(e.target.value)} disabled={busy} placeholder="What is happening? Add #tags"
                className="mt-1.5 w-full resize-none rounded-xl border border-line bg-elevated p-3 text-[16px] focus:border-brand focus:outline-none" />
            </div>
          </div>
          {problem && <p role="alert" className="mt-3 text-[14px] font-semibold text-danger">{problem}</p>}
          {snap && snap.state !== 'cancelled' ? (
            <div className="mt-5" aria-live="polite">
              <div className="flex justify-between text-[13px] font-semibold"><span>{snap.state === 'error' ? snap.error ?? 'The upload stopped.' : snap.state === 'finishing' || snap.state === 'done' ? 'Publishing…' : snap.reconnecting ? 'Waiting for the connection…' : 'Uploading…'}</span><span className="tabular-nums">{percent}%</span></div>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-surface"><div className="h-full rounded-full bg-brand transition-[width]" style={{ width: `${percent}%` }} /></div>
              {snap.state === 'error'
                ? <button type="button" onClick={post} className={`${primary} mt-5`}>Try again</button>
                : <button type="button" onClick={cancel} className="mt-3 h-11 w-full text-[14px] font-semibold text-muted hover:text-ink">Cancel upload</button>}
            </div>
          ) : (
            <div className="mt-5 flex gap-3">
              <button type="button" onClick={() => { setPicked(null); setCaption(''); }} className="h-12 flex-1 rounded-xl border border-line font-semibold hover:bg-surface">Change</button>
              <button type="button" onClick={post} className={`${primary} flex-[2]`}>Post Moment</button>
            </div>
          )}
        </>
      )}
    </main>
  );
}
