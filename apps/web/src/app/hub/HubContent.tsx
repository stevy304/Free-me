'use client';

import { HubRights } from './HubRights';
import * as Icon from '@/components/icons';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import type { PassStatus } from './pass/PassView';
import { HubNotices } from './HubNotices';
import { HubStats } from './HubStats';
import { HubDashboard } from './HubDashboard';
import { HubMoney } from './HubMoney';
import { useShell } from '@/components/shell/ShellContext';
import { useUploads } from '@/components/hub/UploadsContext';
import { VideoDetailsForm } from '@/components/hub/VideoDetailsForm';
import type { HubVideo } from '@/components/hub/types';
import { api } from '@/lib/client-api';
import { compactNumber, duration, fullDate } from '@/lib/format';

const VIS = { PUBLIC: ['details.public', Icon.Globe], UNLISTED: ['details.unlisted', Icon.Link], PRIVATE: ['details.private', Icon.Lock] } as const;

/** Creator Hub: every video with its status, visibility, date, views and reactions; removals and notices in their own tab. */
export function HubContent({ handle, canUploadLong = true }: { handle: string; canUploadLong?: boolean }) {
  const { locale, t } = useShell();
  const params = useSearchParams();
  const [tab, setTab] = useState<'dashboard' | 'videos' | 'stats' | 'money' | 'rights' | 'notices'>(((t) => (t === 'notices' || t === 'stats' || t === 'money' || t === 'rights' || t === 'videos' ? t : 'dashboard'))(params.get('tab')));
  // The Create button on phones opens the upload straight away.
  useEffect(() => { if (params.get('upload') === '1') upload(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const { openDialog, items } = useUploads();
  // A Space without longer-video access posts Moments (free for every Space).
  const upload = () => { if (canUploadLong) openDialog(); else window.location.href = '/moments/new'; };
  const uploadLabel = canUploadLong ? t('hub.uploadVideo') : t('space.postMoment');
  const [videos, setVideos] = useState<HubVideo[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [editing, setEditing] = useState<HubVideo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pass, setPass] = useState<PassStatus | null>(null);
  useEffect(() => { api<PassStatus>('/billing/creator-pass').then(setPass).catch(() => undefined); }, []);
  const [storage, setStorage] = useState<{ usedBytes: number; quotaBytes: number | null } | null>(null);
  useEffect(() => { api<{ usedBytes: number; quotaBytes: number | null }>('/hub/videos/storage').then(setStorage).catch(() => undefined); }, [videos?.length]);

  const load = useCallback(async () => {
    try { const r = await api<{ videos: HubVideo[]; nextCursor: string | null }>('/hub/videos'); setVideos(r.videos); setCursor(r.nextCursor); } catch (e) { setError((e as Error).message); }
  }, []);
  useEffect(() => { void load(); }, [load, items.length]);
  // Refresh while something is uploading or processing.
  useEffect(() => {
    if (!videos?.some((v) => v.status === 'UPLOADING' || v.status === 'PROCESSING' || (v.status === 'READY' && v.processingStage !== 'Ready'))) return;
    const t = setTimeout(() => void load(), 3000);
    return () => clearTimeout(t);
  }, [videos, load]);

  const more = async () => { if (!cursor) return; const r = await api<{ videos: HubVideo[]; nextCursor: string | null }>(`/hub/videos?cursor=${cursor}`); setVideos((v) => [...(v ?? []), ...r.videos]); setCursor(r.nextCursor); };
  const remove = async (v: HubVideo) => {
    if (!window.confirm(t('hub.deleteConfirm', { title: v.title }))) return;
    try { await api(`/hub/videos/${v.id}`, { method: 'DELETE', body: {} }); setVideos((list) => list!.filter((x) => x.id !== v.id)); } catch (e) { setError((e as Error).message); }
  };

  const [appealing, setAppealing] = useState<string | null>(null);
  const appeal = async (v: HubVideo) => {
    if (!window.confirm(t('hub.appealConfirm'))) return;
    setAppealing(v.id); setError(null);
    try {
      await api(`/hub/videos/${v.id}/appeal`, { method: 'POST', body: {} });
      setVideos((list) => list!.map((x) => (x.id === v.id && x.safety ? { ...x, safety: { ...x.safety, appealedAt: new Date().toISOString(), canAppeal: false } } : x)));
    } catch (e) { setError((e as Error).message); } finally { setAppealing(null); }
  };
  const statusCell = (v: HubVideo) => {
    if (v.takenDownAt) return <button type="button" onClick={() => setTab('notices')} className="flex items-start gap-1.5 text-left text-danger hover:underline"><Icon.Warning size={15} className="mt-0.5 shrink-0" />{t('hub.removed')} {v.takedownReason === 'COPYRIGHT' ? t('hub.copyrightNotice') : t('hub.guidelines')}</button>;
    const s = v.safety;
    if (s && (s.decision === 'reject' || s.limited) && s.reason) {
      const rejected = s.decision === 'reject';
      return (
        <span className={`flex flex-col items-start gap-1 ${rejected ? 'text-danger' : 'text-accent'}`}>
          <span className="flex items-start gap-1.5"><Icon.Warning size={15} className="mt-0.5 shrink-0" /><span><b>{t(rejected ? 'hub.notPublished' : 'hub.limited')}:</b> {s.reason}</span></span>
          {s.rightsClaim ? <Link href="/hub?tab=rights" onClick={() => setTab('rights')} className="rounded-full bg-surface px-3 py-1 text-[12px] font-semibold text-ink hover:bg-elevated">{t('upload.dispute')}</Link>
            : s.appealedAt ? <span className="text-muted">{t('hub.appealed')}</span>
            : s.canAppeal && <button type="button" disabled={appealing === v.id} onClick={() => void appeal(v)} className="rounded-full bg-surface px-3 py-1 text-[12px] font-semibold text-ink hover:bg-elevated disabled:opacity-60">{t('hub.appeal')}</button>}
        </span>
      );
    }
    if (v.status === 'FAILED') return <span className="flex items-start gap-1.5 text-danger"><Icon.Warning size={15} className="mt-0.5 shrink-0" />{v.processingError ?? t('hub.processingFailed')}</span>;
    if (v.status === 'UPLOADING') return <span className="text-muted">{t('hub.notFinished')}</span>;
    if (v.status === 'FLAGGED') return <span className="flex items-start gap-1.5 text-accent" title={t('hub.reviewTitle')}><Icon.Clock size={15} className="mt-0.5 shrink-0" />{t('hub.beingReviewed')}</span>;
    if (v.status === 'PROCESSING' || v.processingStage !== 'Ready') return <span className="flex items-center gap-1.5 text-muted"><Icon.Spinner size={14} className="animate-spin" />{v.processingStage} {v.processingProgress}%</span>;
    return <span className="text-muted">{[v.renditions.at(-1), v.isShort ? t('upload.kindMoment') : null, v.isPodcast ? t('upload.kindPodcast') : null].filter(Boolean).join(' · ')}</span>;
  };

  return (
    <div className="mx-auto max-w-[1400px] px-4 py-6 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h1 className="flex items-center gap-2 text-[24px] font-semibold tracking-tight sm:text-[28px]"><Icon.Hub size={28} className="text-brand" />{t('watch.creatorHub')}</h1><p className="text-[14px] text-muted">{t('hub.channel')} <Link href={`/@${handle}`} className="text-brand">@{handle}</Link></p></div>
        <div className="flex flex-wrap gap-2">
          <Link href={`/@${handle}`} className="flex h-10 items-center gap-2 rounded-xl bg-surface px-4 text-[14px] font-semibold hover:bg-surface-hover"><Icon.Channel size={18} />{t('space.view')}</Link>
          <button type="button" onClick={upload} className="flex h-10 items-center gap-2 rounded-xl bg-brand px-5 text-[14px] font-semibold text-on-brand hover:bg-brand-strong"><Icon.Upload size={18} />{uploadLabel}</button>
        </div>
      </div>
      {storage?.quotaBytes ? (() => {
        const share = Math.min(1, storage.usedBytes / storage.quotaBytes);
        const gb = (b: number) => (b / 1e9).toFixed(b < 10e9 ? 1 : 0);
        return (
          <div className="mt-4 max-w-md">
            <div className="flex justify-between text-[13px] text-muted"><span>{t('hub.storage', { used: gb(storage.usedBytes), quota: gb(storage.quotaBytes) })}</span><span>{Math.round(share * 100)}%</span></div>
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-surface" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(share * 100)}>
              <div className={`h-full rounded-full ${share > 0.9 ? 'bg-danger' : 'bg-brand'}`} style={{ width: `${share * 100}%` }} />
            </div>
            {share > 0.9 && <p className="mt-1 text-[13px] text-danger">{t('hub.storageFull')}</p>}
          </div>
        );
      })() : null}
      {pass && (!pass.pass.active || !pass.canUpload) && (
        <p className={`mt-4 flex flex-wrap items-center gap-2 rounded-2xl px-4 py-3 text-[14px] ${pass.canUpload ? 'bg-surface' : 'bg-danger/10 text-danger'}`}>
          {pass.canUpload ? t(pass.freeVideos === 1 ? 'hub.freeLeft.one' : 'hub.freeLeft.other', { left: pass.freeLeft, count: pass.freeVideos }) : pass.reason === 'PASS_LIMIT' ? t('hub.passLimit') : t('hub.freeUsed')}
          <Link href="/hub/pass" className="font-semibold text-brand underline">{t('hub.creatorPass')}</Link>
        </p>
      )}
      <div role="tablist" className="mt-5 flex gap-1 overflow-x-auto border-b border-line [scrollbar-width:none]">
        {([['dashboard', 'hub.tabDashboard', Icon.Home], ['videos', 'hub.tabVideos', Icon.Videos], ['stats', 'hub.tabStats', Icon.Trail], ['money', 'hub.tabMoney', Icon.Wallet], ['rights', 'hub.tabRights', Icon.Scale], ['notices', 'hub.tabNotices', Icon.Shield]] as const).map(([k, l, I]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`-mb-px flex shrink-0 items-center gap-2 whitespace-nowrap border-b-2 px-4 py-2.5 text-[14px] font-medium ${tab === k ? 'border-ink text-ink' : 'border-transparent text-muted hover:text-ink'}`}><I size={18} filled={tab === k} />{t(l)}</button>
        ))}
      </div>
      {tab === 'dashboard' ? <HubDashboard handle={handle} onTab={setTab} /> : tab === 'stats' ? <HubStats /> : tab === 'money' ? <HubMoney /> : tab === 'rights' ? <HubRights /> : tab === 'notices' ? <HubNotices /> : <>
      {error && <p role="alert" className="mt-4 rounded-xl bg-danger/10 px-4 py-3 text-[14px] text-danger">{error}</p>}
      {!videos ? <Icon.Spinner className="mx-auto mt-16 animate-spin text-muted" /> : !videos.length ? (
        <div className="mx-auto mt-16 max-w-sm text-center">
          <div className="mx-auto grid h-24 w-24 place-items-center rounded-full bg-surface text-muted"><Icon.Videos size={40} strokeWidth={1.4} /></div>
          <h2 className="mt-5 text-[18px] font-semibold">{t('hub.noVideos')}</h2>
          <p className="mt-1 text-[14px] text-muted">{t('hub.firstVideo')}</p>
          <button type="button" onClick={upload} className="mt-5 h-10 rounded-xl bg-brand px-5 text-[14px] font-semibold text-on-brand">{uploadLabel}</button>
        </div>
      ) : (
        <>
        {/* Phones: one card per video (the table needs a wide screen). */}
        <ul className="mt-5 divide-y divide-line overflow-hidden rounded-2xl border border-line md:hidden">
          {videos.map((v) => {
            const [visLabel, VisIcon] = VIS[v.visibility];
            return (
              <li key={v.id} className="flex gap-3 p-3">
                <button type="button" onClick={() => setEditing(v)} className={`relative shrink-0 overflow-hidden rounded-lg bg-surface ${v.isShort ? 'aspect-[9/16] w-[72px]' : 'aspect-video w-[128px]'}`} aria-label={t('hub.editX', { title: v.title })}>
                  {v.thumbnailUrl ? <img src={v.thumbnailUrl} alt="" className="h-full w-full object-cover" /> : <span className="grid h-full place-items-center text-faint"><Icon.Videos size={20} /></span>}
                  {v.durationSeconds > 0 && <span className="absolute bottom-1 right-1 rounded bg-black/80 px-1 text-[11px] text-white">{duration(v.durationSeconds)}</span>}
                </button>
                <div className="min-w-0 flex-1">
                  <p className="line-clamp-2 text-[14px] font-semibold leading-snug">{v.title}</p>
                  <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px] text-muted">
                    <span className="inline-flex items-center gap-1"><VisIcon size={13} />{t(visLabel)}</span>
                    {v.membersOnly && <span className="inline-flex items-center gap-1 font-semibold text-accent"><Icon.Lock size={12} />Members</span>}
                    <span>{compactNumber(v.viewCount, locale)} {t('hub.colViews').toLowerCase()}</span>
                    <span>{fullDate(v.publishedAt ?? v.createdAt, locale)}</span>
                  </p>
                  <div className="mt-1 text-[12px]">{statusCell(v)}</div>
                  <div className="mt-1.5 flex gap-1">
                    <button type="button" onClick={() => setEditing(v)} aria-label={t('hub.editX', { title: v.title })} className="rounded-full bg-surface p-2"><Icon.Pencil size={15} /></button>
                    {v.playbackUrl && <Link href={v.isShort ? `/moments?first=${v.id}` : `/watch?v=${v.id}`} aria-label={t('hub.watchX', { title: v.title })} className="rounded-full bg-surface p-2"><Icon.Play size={15} /></Link>}
                    <button type="button" onClick={() => void remove(v)} aria-label={t('hub.deleteX', { title: v.title })} className="rounded-full bg-surface p-2"><Icon.Trash size={15} /></button>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
        <div className="mt-6 hidden overflow-x-auto rounded-2xl border border-line md:block">
          <table className="w-full min-w-[1080px] text-left text-[14px]">
            <thead className="border-b border-line text-[12px] uppercase tracking-wide text-muted"><tr><th className="px-4 py-3 font-medium">{t('hub.colVideo')}</th><th className="px-4 py-3 font-medium">{t('hub.colVisibility')}</th><th className="px-4 py-3 font-medium">{t('hub.colStatus')}</th><th className="px-4 py-3 font-medium">{t('hub.colDate')}</th><th className="px-4 py-3 text-right font-medium">{t('hub.colViews')}</th><th className="px-4 py-3 text-right font-medium">{t('hub.colReactions')}</th><th className="w-28 px-4 py-3" /></tr></thead>
            <tbody className="divide-y divide-line">
              {videos.map((v) => {
                const [visLabel, VisIcon] = VIS[v.visibility];
                return (
                  <tr key={v.id} className="group hover:bg-surface/50">
                    <td className="px-4 py-3">
                      <div className="flex gap-3">
                        <div className="relative aspect-video w-32 shrink-0 overflow-hidden rounded-lg bg-surface">
                          {v.thumbnailUrl ? <img src={v.thumbnailUrl} alt="" className="h-full w-full object-cover" /> : <div className="grid h-full place-items-center text-faint"><Icon.Videos size={22} /></div>}
                          {v.durationSeconds > 0 && <span className="absolute bottom-1 right-1 rounded bg-black/80 px-1 text-[11px] text-white">{duration(v.durationSeconds)}</span>}
                        </div>
                        <div className="min-w-0"><p className="line-clamp-2 font-medium">{v.title}</p><p className="line-clamp-1 text-[12px] text-muted">{v.description || t('hub.addDescription')}</p></div>
                      </div>
                    </td>
                    <td className="px-4 py-3"><span className="flex items-center gap-1.5"><VisIcon size={15} />{t(visLabel)}</span>{v.membersOnly && <span className="mt-1 flex items-center gap-1 text-[12px] font-semibold text-accent"><Icon.Lock size={12} />Members only</span>}</td>
                    <td className="max-w-[220px] px-4 py-3 text-[13px]">{statusCell(v)}</td>
                    <td className="px-4 py-3 text-[13px] text-muted">{fullDate(v.publishedAt ?? v.createdAt, locale)}<br />{v.publishedAt ? t('watch.published') : t('hub.uploaded')}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{compactNumber(v.viewCount, locale)}</td>
                    <td className="px-4 py-3 text-right text-[13px] tabular-nums text-muted">
                      <span className="inline-flex items-center gap-1" title={t('hub.likes')}><Icon.ThumbUp size={14} />{compactNumber(v.likeCount, locale)}</span>
                      <span className="ml-3 inline-flex items-center gap-1" title={t('hub.dislikes')}><Icon.ThumbDown size={14} />{compactNumber(v.dislikeCount, locale)}</span>
                      <span className="ml-3 inline-flex items-center gap-1" title={t('hub.comments')}><Icon.Comment size={14} />{compactNumber(v.commentCount, locale)}</span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex justify-end gap-1 opacity-70 group-hover:opacity-100">
                        <button type="button" onClick={() => setEditing(v)} aria-label={t('hub.editX', { title: v.title })} className="rounded-full p-2 hover:bg-surface"><Icon.Pencil size={17} /></button>
                        {v.playbackUrl && <Link href={v.isShort ? `/moments?first=${v.id}` : `/watch?v=${v.id}`} aria-label={t('hub.watchX', { title: v.title })} className="rounded-full p-2 hover:bg-surface"><Icon.Play size={17} /></Link>}
                        <button type="button" onClick={() => void remove(v)} aria-label={t('hub.deleteX', { title: v.title })} className="rounded-full p-2 hover:bg-surface"><Icon.Trash size={17} /></button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {cursor && <div className="p-3 text-center"><button type="button" onClick={() => void more()} className="rounded-full px-4 py-2 text-[14px] font-medium text-brand hover:bg-brand-soft">{t('hub.showMore')}</button></div>}
        </>
      )}
      </>}
      {editing && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-0 backdrop-blur-sm sm:p-6" role="dialog" aria-modal="true" aria-label={t('hub.videoDetails')}>
          <div className="glass-menu flex h-full w-full max-w-3xl flex-col overflow-hidden text-ink sm:h-auto sm:border sm:border-line sm:max-h-[92dvh] sm:rounded-2xl">
            <header className="flex items-center justify-between border-b border-line px-6 py-4"><h2 className="text-[20px] font-semibold">{t('hub.videoDetails')}</h2><button type="button" onClick={() => setEditing(null)} aria-label={t('watch.close')} className="rounded-full p-2 hover:bg-surface"><Icon.Close size={22} /></button></header>
            <div className="overflow-y-auto px-6 py-6"><VideoDetailsForm video={editing} onSaved={(v) => { setEditing(v); setVideos((list) => list!.map((x) => (x.id === v.id ? v : x))); }} /></div>
          </div>
        </div>
      )}
    </div>
  );
}
