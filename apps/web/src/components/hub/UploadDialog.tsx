'use client';

import * as Icon from '@/components/icons';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { api } from '@/lib/client-api';
import { formatBytes, formatEta } from '@/lib/uploader';
import { useUploads } from './UploadsContext';
import { VideoDetailsForm, prepareThumbnail } from './VideoDetailsForm';
import { LocalPreview } from './LocalPreview';
import type { UploadKind } from './UploadsContext';
import type { HubVideo } from './types';
import { useRealtime } from '@/lib/realtime';
import { useT } from '@/components/shell/ShellContext';
import type { Key } from '@/i18n';

const STEPS = ['upload.step1', 'upload.step2', 'upload.step3'] as const;

const ACCEPT = '.mp4,.m4v,.mov,.mkv,.webm,.avi,.wmv,.flv,.mpeg,.mpg,.3gp,.ts,.mts,video/*';
const AUDIO_ACCEPT = '.mp3,.m4a,.aac,.wav,.ogg,.opus,.flac,audio/*';
const KINDS: Array<{ k: UploadKind; label: Key; hint: Key; icon: typeof Icon.Upload }> = [
  { k: 'video', label: 'upload.kindVideo', hint: 'upload.kindVideoHint', icon: Icon.Videos },
  { k: 'moment', label: 'upload.kindMoment', hint: 'upload.kindMomentHint', icon: Icon.Moments },
  { k: 'podcast', label: 'upload.kindPodcast', hint: 'upload.kindPodcastHint', icon: Icon.Mic },
];

/** "Upload videos": drop a file, it starts uploading at once; fill in the details while it uploads and processes. */
export function UploadDialog() {
  const { dialog, closeDialog, items, start, openDialog } = useUploads();
  const t = useT();
  const [drag, setDrag] = useState(false);
  const [appealing, setAppealing] = useState(false);
  const [kind, setKind] = useState<UploadKind>(dialog.kind);
  useEffect(() => { if (dialog.open) setKind(dialog.kind); }, [dialog.open, dialog.kind]);
  // Podcasts: the cover picture, sent as soon as the upload exists (the podcast video is made from it).
  const [cover, setCover] = useState<{ file: File; url: string } | null>(null);
  const [coverFor, setCoverFor] = useState<number | null>(null);
  const [coverError, setCoverError] = useState<string | null>(null);
  const coverInput = useRef<HTMLInputElement>(null);
  const [video, setVideo] = useState<HubVideo | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const item = items.find((i) => i.id === dialog.uploadId) ?? null;
  const snap = item?.snap;

  // Follow the server-side state (processing progress, thumbnails) once the upload exists.
  // A different upload shows a fresh form; the same upload keeps what the creator typed while it uploaded.
  const shownId = useRef<string | null>(null);
  useEffect(() => {
    if (shownId.current !== (snap?.videoId ?? null)) { shownId.current = snap?.videoId ?? null; setVideo(null); }
    if (!dialog.open || !snap?.videoId) return;
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      const r = await api<{ video: HubVideo }>(`/hub/videos/${snap.videoId}`).catch(() => null);
      if (stop) return;
      if (r) setVideo((cur) => (cur && cur.status === r.video.status && cur.processingStage === r.video.processingStage && cur.processingError === r.video.processingError && cur.renditions.join() === r.video.renditions.join() && cur.processingProgress === r.video.processingProgress && cur.thumbnailCandidates.length === r.video.thumbnailCandidates.length && cur.thumbnailUrl === r.video.thumbnailUrl && (cur.captions?.length ?? 0) === (r.video.captions?.length ?? 0) ? cur : r.video));
      // Stops once the video is finished, failed, or the safety check decided not to publish it.
      if (!r || !['FAILED', 'SUSPENDED'].includes(r.video.status) && r.video.processingStage !== 'Ready' && r.video.safety?.decision !== 'reject') timer = setTimeout(tick, 2500);
    };
    void tick();
    return () => { stop = true; clearTimeout(timer); };
  }, [dialog.open, snap?.videoId, snap?.state === 'done']); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!cover || coverFor === null || !snap?.videoId || item?.id !== coverFor) return;
    const c = cover; setCoverFor(null);
    (async () => {
      try {
        const body = await prepareThumbnail(c.file);
        const res = await fetch(`/api/hub/videos/${snap.videoId}/thumbnail`, { method: 'PUT', body, headers: { 'content-type': body.type || 'application/octet-stream' }, credentials: 'same-origin' });
        if (!res.ok) throw new Error((await res.json().catch(() => ({}))).message ?? t('upload.coverFailed'));
      } catch (e) { setCoverError((e as Error).message); }
    })();
  }, [snap?.videoId, coverFor, cover, item?.id]);

  // Processing progress arrives as it happens; the page asks for the full state then.
  const [bump, setBump] = useState(0);
  useRealtime('captions', () => setBump((b) => b + 1), snap?.videoId ? `video:${snap.videoId}` : null, !!snap?.videoId);
  useRealtime('processing', () => setBump((b) => b + 1), snap?.videoId ? `video:${snap.videoId}` : null, !!snap?.videoId);
  useEffect(() => {
    if (!bump || !snap?.videoId) return;
    let stale = false;
    api<{ video: HubVideo }>(`/hub/videos/${snap.videoId}`).then((r) => {
      if (!stale) setVideo(r.video);
    }).catch(() => undefined);
    return () => { stale = true; };
  }, [bump, snap?.videoId]);

  useEffect(() => {
    if (!dialog.open) return;
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') closeDialog(); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [dialog.open, closeDialog]);

  if (!dialog.open) return null;
  const pick = (files: FileList | null) => {
    const f = files?.[0]; if (!f) return;
    const id = start(f);
    if (kind === 'podcast' && cover) setCoverFor(id);
    openDialog(id, kind);
  };

  const playable = video?.status === 'READY' && !!video.playbackUrl;
  // The safety check decided not to publish it (another app's video, gore, ...): said at once, with the reason.
  const rejected = video?.status === 'FLAGGED' && video.safety?.decision === 'reject' ? video.safety : null;
  const appeal = async () => {
    if (!video) return;
    setAppealing(true);
    try { await api(`/hub/videos/${video.id}/appeal`, { method: 'POST', body: {} }); setVideo({ ...video, safety: { ...video.safety!, appealedAt: new Date().toISOString(), canAppeal: false } }); }
    catch { /* the Hub shows the state; nothing to add here */ } finally { setAppealing(false); }
  };
  const phase = snap?.state === 'done' ? (playable ? 2 : 1) : 0;
  let status: React.ReactNode = null;
  if (snap) {
    const pct = snap.total ? Math.floor((snap.sent / snap.total) * 100) : 0;
    if (snap.state === 'error') status = <span className="flex flex-wrap items-center gap-2 text-danger"><Icon.Warning size={16} />{snap.error}{snap.error?.includes('Creator pass') && <a href="/hub/pass" className="font-semibold text-brand underline">{t('plans.getPass')}</a>}</span>;
    else if (snap.reconnecting) status = <span role="status">{t('upload.reconnecting')}</span>;
    else if (snap.state === 'cancelled') status = t('upload.cancelled');
    else if (snap.state === 'compressing') status = <span className="tabular-nums">{t('upload.compressing', { pct: Math.floor((snap.compress?.progress ?? 0) * 100), size: formatBytes(snap.compress?.originalBytes ?? snap.total) })}</span>;
    else if (snap.state !== 'done') status = <span className="tabular-nums">{snap.state === 'paused' ? t('upload.paused') : snap.state === 'finishing' ? t('upload.finishing') : snap.state === 'starting' ? t('upload.starting') : t('upload.uploadingPct', { pct })} · {t('upload.of', { sent: formatBytes(snap.sent), total: formatBytes(snap.total) })}{snap.compress?.savedBytes ? ` ${t('upload.was', { size: formatBytes(snap.compress.originalBytes) })}` : ''}{snap.state === 'uploading' && snap.bytesPerSecond ? ` · ${formatBytes(snap.bytesPerSecond)}/s · ${formatEta(snap.secondsLeft)}` : ''}</span>;
    else if (video?.status === 'FAILED') status = <span className="flex items-center gap-2 text-danger"><Icon.Warning size={16} />{video.processingError ?? t('upload.failed')}</span>;
    else if (rejected) status = <span className="flex items-center gap-2 font-semibold text-danger"><Icon.Warning size={16} />{t('upload.notPublishedShort')}</span>;
    else if (video?.status === 'FLAGGED') status = t('upload.held');
    else if (video?.status === 'SUSPENDED') status = t('upload.unavailable');
    else if (playable && video.processingError) status = <span className="flex items-center gap-2 text-muted"><Icon.Warning size={16} />{t('upload.step3')} · {video.processingError}</span>;
    else if (playable && video.processingStage === 'Ready') status = video.processingError ?? `${t('upload.complete')}${video.renditions.length ? ` · ${video.renditions.at(-1)}` : ''}`;
    else if (playable) status = video.processingStage === 'Playable · adding qualities' ? `${t('upload.step3')} · ${t('upload.higherQualities')}` : `${t('upload.step3')} · ${t('upload.finishingProcessing')}`;
    else status = <span className="tabular-nums">{video?.status === 'PROCESSING' ? `${video.processingStage ?? t('upload.step2')} · ${video.processingProgress}%` : t('upload.waiting')}</span>;
  }
  const bar = snap ? (snap.state === 'done' ? (video?.processingProgress ?? 0) : snap.state === 'compressing' ? (snap.compress?.progress ?? 0) * 100 : snap.total ? (snap.sent / snap.total) * 100 : 0) : 0;

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-0 backdrop-blur-sm sm:p-6" role="dialog" aria-modal="true" aria-labelledby="launchpad-title">
      <div className="glass-menu flex h-full w-full max-w-[960px] flex-col overflow-hidden text-ink sm:h-auto sm:border sm:border-line sm:max-h-[92dvh] sm:rounded-2xl">
        <header className="flex items-center justify-between border-b border-line px-6 py-4">
          <div className="min-w-0">
            <h2 id="launchpad-title" className="text-[20px] font-semibold">{t('upload.launchpad')}</h2>
            <p className="truncate text-[13px] text-muted">{snap?.title ?? t('upload.subtitle')}</p>
          </div>
          <button type="button" onClick={closeDialog} aria-label={t('upload.close')} className="rounded-full p-2 hover:bg-surface"><Icon.Close size={22} /></button>
        </header>

        {!item ? (
          <div className={`m-6 flex flex-1 flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-16 text-center ${drag ? 'border-brand bg-brand-soft' : 'border-transparent'}`}
            onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)} onDrop={(e) => { e.preventDefault(); setDrag(false); pick(e.dataTransfer.files); }}>
            <div role="radiogroup" aria-label={t('upload.whatPosting')} className="mb-8 grid w-full max-w-xl grid-cols-3 gap-2">
              {KINDS.map((x) => (
                <button key={x.k} type="button" role="radio" aria-checked={kind === x.k} onClick={() => setKind(x.k)}
                  className={`rounded-2xl border-2 px-3 py-3 text-center ${kind === x.k ? 'border-brand bg-brand-soft' : 'border-line hover:border-faint'}`}>
                  <x.icon size={24} className="mx-auto" filled={kind === x.k} /><span className="mt-1 block text-[14px] font-bold">{t(x.label)}</span><span className="block text-[11px] leading-4 text-muted">{t(x.hint)}</span>
                </button>
              ))}
            </div>
            {kind === 'podcast' ? (
              <>
                <button type="button" onClick={() => coverInput.current?.click()} className="relative grid h-40 w-40 place-items-center overflow-hidden rounded-3xl bg-surface text-muted hover:bg-surface-hover" aria-label={t('upload.chooseCover')}>
                  {cover ? <img src={cover.url} alt={t('upload.cover')} className="h-full w-full object-cover" /> : <span className="flex flex-col items-center gap-1 text-[13px]"><Icon.ImageAdd size={36} strokeWidth={1.4} />{t('upload.cover')}</span>}
                </button>
                <input ref={coverInput} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) setCover({ file: f, url: URL.createObjectURL(f) }); e.target.value = ''; }} />
                <p className="mt-4 text-[15px]">{t('upload.podcastSteps')}</p>
                <p className="mt-1 text-[13px] text-muted">{t('upload.waveform')}</p>
                <button type="button" disabled={!cover} onClick={() => input.current?.click()} className="mt-6 h-10 rounded-xl bg-brand px-5 text-[14px] font-semibold text-on-brand hover:opacity-90 disabled:opacity-50">{t('upload.selectSound')}</button>
                <input ref={input} type="file" accept={AUDIO_ACCEPT} hidden onChange={(e) => { pick(e.target.files); e.target.value = ''; }} />
              </>
            ) : (
              <>
                <div className="grid h-32 w-32 place-items-center rounded-full bg-surface text-muted">{kind === 'moment' ? <Icon.Moments size={52} strokeWidth={1.4} /> : <Icon.Upload size={52} strokeWidth={1.4} />}</div>
                <p className="mt-6 text-[15px]">
                  {/* Phones cannot drag files: there it says to choose one. */}
                  <span className="max-sm:hidden">{kind === 'moment' ? t('upload.dropMoment') : t('upload.dropVideo')}</span>
                  <span className="sm:hidden">{kind === 'moment' ? t('upload.pickMoment') : t('upload.pickVideo')}</span>
                </p>
                <p className="mt-1 text-[13px] text-muted">{kind === 'moment' ? t('upload.momentHint') : t('upload.privateHint')}</p>
                <button type="button" onClick={() => input.current?.click()} className="mt-6 h-10 rounded-xl bg-brand px-5 text-[14px] font-semibold text-on-brand hover:opacity-90">{t('upload.selectFile')}</button>
                <input ref={input} type="file" accept={ACCEPT} hidden onChange={(e) => { pick(e.target.files); e.target.value = ''; }} />
              </>
            )}
            <p className="mt-8 max-w-md text-[12px] leading-5 text-faint">{kind === 'podcast' ? t('upload.podcastLong') : t('upload.formats')}</p>
          </div>
        ) : rejected ? (
          <div role="alert" className="m-6 flex flex-1 flex-col items-center justify-center rounded-2xl bg-danger/5 px-6 py-12 text-center">
            <span className="grid h-16 w-16 place-items-center rounded-full bg-danger/15 text-danger"><Icon.Warning size={34} /></span>
            <h3 className="mt-5 max-w-lg font-display text-[22px] font-bold">{t('upload.notPublishedTitle')}</h3>
            {rejected.reason && <p className="mt-3 max-w-lg text-[15px] leading-6">{rejected.reason}</p>}
            <p className="mt-3 max-w-lg text-[13px] text-muted">{rejected.rightsClaim ? t('upload.disputeNext') : rejected.appealedAt ? t('hub.appealed') : t('upload.notPublishedNext')}</p>
            <div className="mt-6 flex flex-wrap justify-center gap-2">
              {rejected.rightsClaim && <Link href="/hub?tab=rights" onClick={closeDialog} className="flex h-10 items-center rounded-xl bg-surface px-4 text-[14px] font-semibold hover:bg-surface-hover">{t('upload.dispute')}</Link>}
              {rejected.canAppeal && <button type="button" disabled={appealing} onClick={() => void appeal()} className="h-10 rounded-xl bg-surface px-4 text-[14px] font-semibold hover:bg-surface-hover disabled:opacity-60">{t('hub.appeal')}</button>}
              <button type="button" onClick={closeDialog} className="h-10 rounded-xl bg-brand px-5 text-[14px] font-semibold text-on-brand hover:opacity-90">{t('upload.close')}</button>
            </div>
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col-reverse gap-6 overflow-y-auto px-6 py-6 lg:flex-row">
            <div className="min-w-0 flex-1">
              {coverError && <p role="alert" className="mb-3 rounded-xl bg-danger/10 px-3 py-2 text-[14px] text-danger">{coverError}</p>}
              {video ? <VideoDetailsForm key={video.id} video={video} onSaved={setVideo} saveLabel={t('comments.save')} /> : <div className="flex items-center gap-2 text-[14px] text-muted"><Icon.Spinner size={16} className="animate-spin" />{t('upload.preparing')}</div>}
            </div>
            <aside className="lg:w-[320px] lg:shrink-0">
              <div className="overflow-hidden rounded-xl bg-surface">
                <div className="grid aspect-video place-items-center bg-black/80 text-[13px] text-white/80">
                  {/* Until the server has a playable version, the creator watches their own file from this device. */}
                  {playable && video?.thumbnailUrl ? <img src={video.thumbnailUrl} alt="" className="h-full w-full object-cover" />
                    : <LocalPreview file={snap?.state === 'cancelled' ? null : item.upload.original} className="h-full w-full bg-black object-contain"
                        fallback={video?.thumbnailUrl ? <img src={video.thumbnailUrl} alt="" className="h-full w-full object-cover" /> : snap?.state === 'done' ? <span className="flex items-center gap-2"><Icon.Spinner size={16} className="animate-spin" />{t('upload.processing')}</span> : t('upload.uploadingDots')} />}
                </div>
                {video && !playable && video.visibility !== 'PRIVATE' && ['UPLOADING', 'PROCESSING'].includes(video.status) && snap?.state !== 'error' && snap?.state !== 'cancelled' && (
                  <p role="status" className="flex gap-2 bg-brand-soft px-3 py-2 text-[13px] leading-5 text-brand"><Icon.CheckCircle size={16} className="mt-0.5 shrink-0" />{t('upload.publishedLocal')}</p>
                )}
                <div className="space-y-2 p-3 text-[13px]">
                  {video && <div><p className="text-muted">{t('upload.videoLink')}</p>{playable ? <Link href={`/watch?v=${video.id}`} target="_blank" className="flex items-center gap-1 break-all text-brand">{t('upload.openVideo')}<Icon.ExternalLink size={13} /></Link> : <p className="break-all text-faint">/watch?v={video.id}</p>}</div>}
                  <div><p className="text-muted">{t('upload.file')}</p><p className="break-all">{item.upload.original.name} · {formatBytes(item.upload.original.size)}{item.upload.file !== item.upload.original ? ` · ${t('upload.sendingCopy', { size: formatBytes(item.upload.file.size) })}` : ''}</p></div>
                </div>
              </div>
            </aside>
          </div>
        )}

        {snap && (
          <footer className="border-t border-line px-6 py-3">
            <ol aria-label={t('upload.steps')} className="mb-3 grid grid-cols-3 gap-2 text-[12px] font-semibold sm:text-[13px]">
              {STEPS.map((step, index) => (
                <li key={step} aria-current={index === phase ? 'step' : undefined}
                  className={`flex items-center gap-1.5 rounded-lg px-2 py-1.5 ${index <= phase ? 'bg-brand-soft text-brand' : 'bg-surface text-muted'}`}>
                  {index < phase && <Icon.CheckCircle size={14} className="shrink-0" />}{t(step)}
                </li>
              ))}
            </ol>
            <div className="h-1 overflow-hidden rounded-full bg-surface"><div className={`h-full transition-[width] duration-500 ${snap.state === 'error' ? 'bg-danger' : 'bg-brand'}`} style={{ width: `${Math.max(2, bar)}%` }} /></div>
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[13px] text-muted">
              <span className="min-w-0">{status}</span>
              <span className="flex gap-2">
                {snap.state === 'compressing' && <button type="button" onClick={() => item!.upload.skipCompression()} className="flex items-center gap-1 rounded-full px-3 py-1 hover:bg-surface">{t('upload.original')}</button>}
                {snap.state === 'uploading' && <button type="button" onClick={() => item!.upload.pause()} className="flex items-center gap-1 rounded-full px-3 py-1 hover:bg-surface"><Icon.Pause size={14} />{t('upload.pause')}</button>}
                {(snap.state === 'paused' || snap.state === 'error') && <button type="button" onClick={() => item!.upload.resume()} className="flex items-center gap-1 rounded-full px-3 py-1 text-brand hover:bg-surface"><Icon.Play size={14} />{t('upload.resume')}</button>}
                {snap.state !== 'done' && snap.state !== 'cancelled' && snap.state !== 'finishing' && <button type="button" onClick={() => void item!.upload.cancel()} className="rounded-full px-3 py-1 hover:bg-surface">{t('upload.cancel')}</button>}
              </span>
            </div>
          </footer>
        )}
      </div>
    </div>
  );
}
