import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Check, Clapperboard, Clock3, Smartphone, Upload, X } from 'lucide-react';
import { api } from '../api';
import type { SessionState } from '../hooks';
import { VideoUpload, type UploadSnapshot } from '../upload/uploader';
import { GlassButton } from './GlassCard';

/** What makes a Moment (as the API decides when it processes the file): vertical, and up to 3 minutes. */
export const MOMENT_MAX_SECONDS = 180;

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
 * Create: Getplay takes Moments only. The sheet says so first, checks the chosen video is one (vertical, up to 3
 * minutes) before uploading, then uploads it (resumable, in parts) and publishes it with its caption.
 */
export function CreateMoment({ session, onNeedSignIn, onSpaceCreated, onClose, onPosted }: {
  session: SessionState; onNeedSignIn: () => void; onSpaceCreated: () => Promise<void>; onClose: () => void; onPosted: () => void;
}) {
  const [picked, setPicked] = useState<Picked | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [caption, setCaption] = useState('');
  const [snap, setSnap] = useState<UploadSnapshot | null>(null);
  const [posted, setPosted] = useState(false);
  const [space, setSpace] = useState({ name: '', handle: '' });
  const [busy, setBusy] = useState(false);
  const upload = useRef<VideoUpload | null>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => () => { if (picked) URL.revokeObjectURL(picked.url); }, [picked]);
  useEffect(() => { const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && !upload.current) onClose(); }; window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key); }, [onClose]);

  // Once the file is stored, it is published with its caption.
  useEffect(() => {
    if (snap?.state !== 'done' || !snap.videoId || posted) return;
    const text = caption.trim();
    const title = (text.split('\n')[0] || picked?.file.name.replace(/\.[^.]+$/, '') || 'My Moment').slice(0, 100);
    api.publish(snap.videoId, title, text).then(() => { setPosted(true); upload.current = null; onPosted(); })
      .catch((e: unknown) => setProblem(e instanceof Error ? e.message : 'The Moment was uploaded but could not be published. Try again from Creator Hub.'));
  }, [snap?.state]); // eslint-disable-line react-hooks/exhaustive-deps

  const choose = async (file: File | undefined) => {
    if (!file) return;
    setProblem(null);
    try {
      const p = await inspect(file);
      if (p.width > p.height) { URL.revokeObjectURL(p.url); setProblem('This video is landscape. Getplay takes Moments only: hold the phone upright (vertical, 9:16).'); return; }
      if (p.seconds > MOMENT_MAX_SECONDS + 0.5) { URL.revokeObjectURL(p.url); setProblem(`This video is ${Math.floor(p.seconds / 60)} min ${Math.round(p.seconds % 60)} s long. A Moment is at most 3 minutes: trim it and try again.`); return; }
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

  const makeSpace = async () => {
    setBusy(true); setProblem(null);
    try { await api.createSpace(space.name.trim(), space.handle.trim().replace(/^@/, '')); await onSpaceCreated(); }
    catch (e) { setProblem(e instanceof Error ? e.message : 'Your Space could not be created.'); }
    finally { setBusy(false); }
  };

  const clay = 'flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-clay font-bold text-kaolin shadow-[0_6px_20px_rgba(214,95,54,0.4)] disabled:opacity-50';
  const field = 'min-h-12 w-full rounded-2xl border border-white/25 bg-white/10 px-4 text-[16px] placeholder:text-white/55 focus:border-clay focus:outline-none';
  const percent = snap && snap.total ? Math.round((snap.sent / snap.total) * 100) : 0;
  const account = session.status === 'signed-in' ? session.account : null;

  const rules = (
    <ul className="mt-4 space-y-2.5 text-[14px]">
      <li className="flex items-center gap-3"><Smartphone size={20} className="shrink-0 text-clay" aria-hidden /><span><b>Vertical</b>: the phone held upright (9:16)</span></li>
      <li className="flex items-center gap-3"><Clock3 size={20} className="shrink-0 text-clay" aria-hidden /><span><b>Up to 3 minutes</b> long</span></li>
      <li className="flex items-center gap-3"><Clapperboard size={20} className="shrink-0 text-clay" aria-hidden /><span>It plays in <b>Moments</b>, and on Home among the videos</span></li>
    </ul>
  );

  return (
    <motion.div role="dialog" aria-modal="true" aria-labelledby="create-title" className="glass glass-reading absolute inset-x-2 bottom-2 z-50 max-h-[92%] overflow-y-auto overflow-x-hidden rounded-[28px] p-6 pt-8 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:inset-x-auto sm:left-1/2 sm:top-1/2 sm:bottom-auto sm:w-[420px] sm:-translate-x-1/2 sm:-translate-y-1/2"
      initial={{ y: '105%', opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: '105%', opacity: 0 }} transition={{ type: 'spring', stiffness: 380, damping: 36 }}>
      <div aria-hidden className="imigongo-band absolute inset-x-0 top-0" />
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 id="create-title" className="font-display text-[22px] font-bold leading-tight">{posted ? 'Your Moment is posted' : 'Add a Moment'}</h2>
          <div aria-hidden className="zigzag mt-2 w-20" />
        </div>
        {!(snap && !posted && snap.state !== 'error' && snap.state !== 'cancelled') && <GlassButton label="Close" onClick={onClose} className="rounded-full"><X size={20} /></GlassButton>}
      </div>

      {posted ? (
        <>
          <p className="mt-4 flex items-start gap-2 text-[15px] text-white/90"><Check size={20} className="mt-0.5 shrink-0 text-lime" aria-hidden />It shows in Moments as soon as it is ready, usually within a minute or two.</p>
          <button type="button" onClick={onClose} className={`${clay} mt-6`}>Done</button>
        </>
      ) : !account ? (
        <>
          <p className="mt-4 text-[15px] text-white/90">On Getplay you post <b>Moments only</b>: short vertical videos.</p>
          {rules}
          <button type="button" onClick={onNeedSignIn} className={`${clay} mt-6`}>Sign in to post</button>
        </>
      ) : !account.channel ? (
        <form onSubmit={(e) => { e.preventDefault(); void makeSpace(); }}>
          <p className="mt-4 text-[15px] text-white/90">Moments are posted from your <b>Space</b>, where people tune in to you. Create it first.</p>
          <label className="mt-4 block text-[13px] font-semibold text-white/85" htmlFor="gp-space-name">Name</label>
          <input id="gp-space-name" required maxLength={60} value={space.name} onChange={(e) => setSpace({ ...space, name: e.target.value })} placeholder="Kalisa Dance" className={`${field} mt-1.5`} />
          <label className="mt-3 block text-[13px] font-semibold text-white/85" htmlFor="gp-space-handle">Handle</label>
          <input id="gp-space-handle" required maxLength={30} value={space.handle} onChange={(e) => setSpace({ ...space, handle: e.target.value.toLowerCase().replace(/[^a-z0-9._@]/g, '') })} placeholder="kalisa" autoCapitalize="none" className={`${field} mt-1.5`} />
          {problem && <p role="alert" className="mt-3 text-[14px] font-semibold text-pink">{problem}</p>}
          <button type="submit" disabled={busy || !space.name.trim() || !space.handle.trim()} className={`${clay} mt-5`}>{busy ? 'Creating…' : 'Create my Space'}</button>
        </form>
      ) : !picked ? (
        <>
          <p className="mt-4 text-[15px] text-white/90">On Getplay you post <b>Moments only</b>. Choose a video that is:</p>
          {rules}
          <input ref={input} type="file" accept="video/*" className="sr-only" aria-label="Choose a video" onChange={(e) => { void choose(e.target.files?.[0]); e.target.value = ''; }} />
          {problem && <p role="alert" className="mt-4 rounded-2xl bg-pink/15 p-3 text-[14px] font-semibold text-pink">{problem}</p>}
          <button type="button" onClick={() => input.current?.click()} className={`${clay} mt-6`}><Upload size={20} aria-hidden />Choose a video</button>
        </>
      ) : (
        <>
          <div className="mt-4 flex gap-4">
            <video src={picked.url} muted playsInline loop autoPlay className="aspect-[9/16] w-28 shrink-0 rounded-2xl bg-black object-cover" aria-label="Your Moment" />
            <div className="min-w-0 flex-1">
              <p className="text-[13px] text-white/75">{Math.floor(picked.seconds / 60)}:{String(Math.round(picked.seconds % 60)).padStart(2, '0')} · vertical · a Moment</p>
              <label className="mt-2 block text-[13px] font-semibold text-white/85" htmlFor="gp-caption">Caption</label>
              <textarea id="gp-caption" rows={4} maxLength={2000} value={caption} onChange={(e) => setCaption(e.target.value)} disabled={!!snap} placeholder="What is happening? Add #tags" className={`${field} mt-1.5 resize-none py-3`} />
            </div>
          </div>
          {problem && <p role="alert" className="mt-3 text-[14px] font-semibold text-pink">{problem}</p>}
          {snap && snap.state !== 'cancelled' ? (
            <div className="mt-5" aria-live="polite">
              <div className="flex justify-between text-[13px] font-semibold"><span>{snap.state === 'error' ? snap.error ?? 'The upload stopped.' : snap.state === 'finishing' || snap.state === 'done' ? 'Publishing…' : snap.reconnecting ? 'Waiting for the connection…' : 'Uploading…'}</span><span className="tabular-nums">{percent}%</span></div>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-white/15"><div className="h-full rounded-full bg-clay transition-[width]" style={{ width: `${percent}%` }} /></div>
              {snap.state === 'error'
                ? <button type="button" onClick={post} className={`${clay} mt-5`}>Try again</button>
                : <button type="button" onClick={cancel} className="mt-3 min-h-11 w-full text-[14px] font-semibold text-white/80">Cancel upload</button>}
            </div>
          ) : (
            <div className="mt-5 flex gap-3">
              <button type="button" onClick={() => { setPicked(null); setCaption(''); }} className="glass glass-interactive min-h-12 flex-1 rounded-full font-semibold">Change</button>
              <button type="button" onClick={post} className={`${clay} flex-[2]`}>Post Moment</button>
            </div>
          )}
        </>
      )}
    </motion.div>
  );
}
