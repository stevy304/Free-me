'use client';

import * as Icon from '@/components/icons';
import type { Key } from '@/i18n';
import { useEffect, useRef, useState } from 'react';
import { LanguageSelect, inputClass } from '../Pickers';
import { languageName } from '@getplay/shared';
import { api } from '@/lib/client-api';
import type { Category } from '@/lib/types';
import type { HubVideo } from './types';
import { useShell, useT } from '@/components/shell/ShellContext';

const VISIBILITY: Array<{ v: HubVideo['visibility']; label: Key; help: Key; Icon: typeof Icon.Lock }> = [
  { v: 'PRIVATE', label: 'details.private', help: 'details.privateHelp', Icon: Icon.Lock },
  { v: 'UNLISTED', label: 'details.unlisted', help: 'details.unlistedHelp', Icon: Icon.Link },
  { v: 'PUBLIC', label: 'details.public', help: 'details.publicHelp', Icon: Icon.Globe },
] as const;

const MAX_BYTES = 2 * 1024 * 1024;

/**
 * Makes any picture the browser can open into an upload the server accepts: small JPEG, PNG and WebP files go
 * as they are; anything larger than 1280x720 or 2 MB, or in another format (HEIC, GIF, BMP...), is redrawn as a JPEG.
 */
export async function prepareThumbnail(f: File): Promise<Blob> {
  const fine = ['image/jpeg', 'image/png', 'image/webp'].includes(f.type) && f.size <= MAX_BYTES;
  let img: ImageBitmap;
  try { img = await createImageBitmap(f); } catch {
    if (fine) return f;
    throw new Error('This picture could not be opened. Use a JPEG, PNG or WebP image.');
  }
  if (fine && img.width <= 1920 && img.height <= 1080) { img.close(); return f; }
  const scale = Math.min(1, 1280 / img.width, 720 / img.height);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(img.width * scale)); canvas.height = Math.max(1, Math.round(img.height * scale));
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, canvas.width, canvas.height); // transparent PNGs get a dark backdrop, not black-on-nothing
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height); img.close();
  for (const q of [0.9, 0.8, 0.7, 0.55]) {
    const b = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, 'image/jpeg', q));
    if (b && b.size <= MAX_BYTES) return b;
  }
  throw new Error('The image is too large. Try a smaller picture.');
}

/** Title, description, thumbnail, audience, category, tags, language and visibility of one video. */
export function VideoDetailsForm({ video, onSaved, saveLabel }: { video: HubVideo; onSaved: (v: HubVideo) => void; saveLabel?: string }) {
  const t = useT();
  const [title, setTitle] = useState(video.title);
  const [description, setDescription] = useState(video.description ?? '');
  const [visibility, setVisibility] = useState(video.visibility);
  const [category, setCategory] = useState(video.category?.slug ?? '');
  const [tags, setTags] = useState(video.tags.join(', '));
  const [language, setLanguage] = useState<string | null>(video.language);
  const [kids, setKids] = useState<boolean | null>(video.publishedAt || video.madeForKids ? video.madeForKids : null);
  const [comments, setComments] = useState(video.commentsEnabled);
  // Paid Spaces: a video can be for members only (Moments always stay free).
  const { viewer } = useShell();
  const [paid, setPaid] = useState<{ priceUsdCents: number | null } | null>(null);
  const [membersOnly, setMembersOnly] = useState(!!video.membersOnly);
  useEffect(() => {
    const handle = viewer?.channel?.handle;
    if (!handle || video.isShort) return;
    api<{ mode: 'FREE' | 'PAID'; priceUsdCents: number | null }>(`/spaces/${encodeURIComponent(handle)}/membership`).then((m) => { if (m.mode === 'PAID') setPaid({ priceUsdCents: m.priceUsdCents }); }).catch(() => undefined);
  }, [viewer?.channel?.handle, video.isShort]);
  const [thumb, setThumb] = useState<number | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  // Moments (vertical videos; shown while the shape is not known yet): the sound used, and a series to be an episode of.
  const moment = video.isShort || !video.width || (video.height ?? 0) > (video.width ?? 0);
  const [sound, setSound] = useState(video.soundTitle ?? '');
  const [seriesId, setSeriesId] = useState(video.seriesId ?? '');
  const [episode, setEpisode] = useState(video.episodeNumber ? String(video.episodeNumber) : '');
  const [series, setSeries] = useState<Array<{ id: string; title: string; episodes: number }>>([]);
  const [newSeries, setNewSeries] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const file = useRef<HTMLInputElement>(null);

  useEffect(() => { if (moment) api<{ series: Array<{ id: string; title: string; episodes: number }> }>('/hub/series').then((r) => setSeries(r.series)).catch(() => undefined); }, [moment]);
  useEffect(() => { fetch('/api/categories').then((r) => r.json()).then((d) => setCategories(d.categories ?? [])).catch(() => undefined); }, []);

  const save = async () => {
    if (kids === null) { setMessage({ ok: false, text: t('details.kidsRequired') }); return; }
    setBusy(true); setMessage(null);
    try {
      // A new series is made first, then the video goes in it.
      let sid = seriesId;
      if (moment && newSeries !== null && newSeries.trim()) {
        const made = await api<{ series: { id: string; title: string; episodes: number } }>('/hub/series', { method: 'POST', body: { title: newSeries.trim() } });
        setSeries((x) => [made.series, ...x]); setSeriesId(made.series.id); setNewSeries(null); sid = made.series.id;
      }
      const r = await api<{ video: HubVideo }>(`/hub/videos/${video.id}`, { method: 'PATCH', body: {
        title, description, visibility, category: category || null, language, madeForKids: kids, commentsEnabled: comments,
        ...(paid || video.membersOnly ? { membersOnly } : {}),
        tags: tags.split(',').map((t) => t.trim()).filter(Boolean), ...(thumb !== null ? { thumbnail: thumb } : {}),
        ...(moment ? { soundTitle: sound.trim() || null, seriesId: sid || null, ...(sid && Number(episode) > 0 ? { episodeNumber: Number(episode) } : {}) } : {}),
      } });
      if (r.video.episodeNumber) setEpisode(String(r.video.episodeNumber));
      setMessage({ ok: true, text: visibility === 'PRIVATE' ? t('details.saved') : video.status === 'READY' ? t('watch.published') : t('details.savedLater') });
      onSaved(r.video);
    } catch (e) { setMessage({ ok: false, text: e instanceof Error ? e.message : t('details.couldNotSave') }); } finally { setBusy(false); }
  };
  const uploadThumb = async (f: File) => {
    setBusy(true); setMessage(null);
    try {
      const body = await prepareThumbnail(f);
      const res = await fetch(`/api/hub/videos/${video.id}/thumbnail`, { method: 'PUT', body, headers: { 'content-type': body.type || 'application/octet-stream' }, credentials: 'same-origin' });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.message ?? (res.status === 413 ? t('details.imageLarge') : t('details.imageFailed')));
      setThumb(null); onSaved(d.video); setMessage({ ok: true, text: t('details.thumbUpdated') });
    } catch (e) { setMessage({ ok: false, text: (e as Error).message }); } finally { setBusy(false); }
  };

  const label = 'text-[14px] font-medium';
  const chosen = thumb ?? (video.customThumbnail ? -1 : video.thumbnailCandidates.findIndex((u) => video.thumbnailUrl && u.split('?')[0] === video.thumbnailUrl.split('?')[0]));
  return (
    <form className="space-y-6" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <div>
        <label htmlFor="v-title" className={label}>{t('details.title')}</label>
        <input id="v-title" required maxLength={100} value={title} onChange={(e) => setTitle(e.target.value)} className={`${inputClass} mt-2`} />
        <p className="mt-1 text-right text-[12px] text-faint">{title.length}/100</p>
      </div>
      <div>
        <label htmlFor="v-desc" className={label}>{t('details.description')}</label>
        <textarea id="v-desc" rows={5} maxLength={5000} value={description} onChange={(e) => setDescription(e.target.value)} placeholder={t('details.descPlaceholder')}
          className="mt-2 w-full rounded-xl border border-line bg-bg px-3 py-2.5 text-[15px] outline-none focus:border-brand" />
      </div>
      <div>
        <p className={label}>{t('details.thumbnail')}</p>
        <p className="text-[13px] text-muted">{t('details.thumbHelp')}</p>
        <div className="mt-3 flex flex-wrap gap-3">
          <button type="button" disabled={!video.thumbnailCandidates.length || busy} onClick={() => file.current?.click()}
            className="flex aspect-video w-36 flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-line text-[12px] text-muted hover:bg-surface disabled:opacity-50">
            <Icon.ImageAdd size={20} />Upload thumbnail
          </button>
          <input ref={file} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void uploadThumb(f); e.target.value = ''; }} />
          {video.customThumbnail && video.thumbnailUrl && (
            <span className={`relative aspect-video w-36 overflow-hidden rounded-lg ring-2 ${chosen === -1 ? 'ring-ink' : 'ring-transparent'}`}><img src={video.thumbnailUrl} alt="Custom thumbnail" className="h-full w-full object-cover" /></span>
          )}
          {video.thumbnailCandidates.length ? video.thumbnailCandidates.map((u, i) => (
            <button key={u} type="button" onClick={() => setThumb(i)} aria-pressed={chosen === i} className={`relative aspect-video w-36 overflow-hidden rounded-lg ring-2 ${chosen === i ? 'ring-ink' : 'ring-transparent hover:ring-line'}`}>
              <img src={u} alt={t('details.frame', { n: i + 1 })} className="h-full w-full object-cover" />{chosen === i && <Icon.Check size={18} className="absolute right-1 top-1 rounded-full bg-black/70 p-0.5 text-white" />}
            </button>
          )) : <p className="flex items-center gap-2 text-[13px] text-muted"><Icon.Spinner size={14} className="animate-spin" />{t('details.framesLater')}</p>}
        </div>
      </div>
      <fieldset>
        <legend className={label}>{t('details.audience')}</legend>
        <p className="text-[13px] text-muted">{t('details.kidsHelp')}</p>
        <div className="mt-2 space-y-1.5 text-[14px]">
          <label className="flex items-center gap-3"><input type="radio" name="kids" checked={kids === true} onChange={() => setKids(true)} className="h-4 w-4 accent-[var(--brand)]" />{t('details.kidsYes')}</label>
          <label className="flex items-center gap-3"><input type="radio" name="kids" checked={kids === false} onChange={() => setKids(false)} className="h-4 w-4 accent-[var(--brand)]" />{t('details.kidsNo')}</label>
        </div>
      </fieldset>
      <div className="grid gap-5 sm:grid-cols-2">
        <div>
          <label htmlFor="v-cat" className={label}>{t('details.category')}</label>
          <select id="v-cat" value={category} onChange={(e) => setCategory(e.target.value)} className={`${inputClass} mt-2`}>
            <option value="">{t('details.none')}</option>{categories.map((c) => <option key={c.id} value={c.slug}>{c.name}</option>)}
          </select>
        </div>
        <div><label htmlFor="v-lang" className={label}>{t('details.language')}</label><div className="mt-2"><LanguageSelect id="v-lang" allowEmpty value={language} onChange={setLanguage} /></div></div>
        <div className="sm:col-span-2"><Captions video={video} onSaved={onSaved} /></div>
        {moment && (
          <>
            <div className="sm:col-span-2">
              <label htmlFor="v-sound" className={label}><span className="inline-flex items-center gap-1.5"><Icon.Music size={15} />Sound</span></label>
              <input id="v-sound" value={sound} maxLength={100} onChange={(e) => setSound(e.target.value)} placeholder="Original sound (or the song's name, such as Amahoro by …)" className={`${inputClass} mt-2`} />
              <p className="mt-1 text-[12px] text-muted">Shown on your Moment. A song a rights holder lets people use is named automatically.</p>
            </div>
            <div>
              <label htmlFor="v-series" className={label}>Series</label>
              {newSeries === null ? (
                <select id="v-series" value={seriesId} onChange={(e) => { if (e.target.value === '__new') setNewSeries(''); else { setSeriesId(e.target.value); setEpisode(''); } }} className={`${inputClass} mt-2`}>
                  <option value="">Not part of a series</option>
                  {series.map((s) => <option key={s.id} value={s.id}>{s.title} ({s.episodes})</option>)}
                  <option value="__new">+ New series…</option>
                </select>
              ) : (
                <div className="mt-2 flex gap-2">
                  <input id="v-series" autoFocus value={newSeries} maxLength={80} onChange={(e) => setNewSeries(e.target.value)} placeholder="Series name, such as The Lake House" className={inputClass} />
                  <button type="button" onClick={() => setNewSeries(null)} className="shrink-0 rounded-xl px-3 text-[13px] font-semibold hover:bg-surface">Cancel</button>
                </div>
              )}
              <p className="mt-1 text-[12px] text-muted">A story in parts: people see &quot;Episode 2 of 5&quot; and can play the next one.</p>
            </div>
            {(seriesId || newSeries !== null) && (
              <div>
                <label htmlFor="v-episode" className={label}>Episode number</label>
                <input id="v-episode" inputMode="numeric" value={episode} onChange={(e) => setEpisode(e.target.value.replace(/\D/g, '').slice(0, 4))} placeholder="Next after the last one" className={`${inputClass} mt-2`} />
              </div>
            )}
          </>
        )}
        <div className="sm:col-span-2"><label htmlFor="v-tags" className={label}>{t('details.tags')}</label><input id="v-tags" value={tags} onChange={(e) => setTags(e.target.value)} placeholder={t('details.tagsPlaceholder')} className={`${inputClass} mt-2`} /></div>
      </div>
      <label className={`flex items-start gap-3 rounded-xl border border-line p-3 ${kids ? 'opacity-60' : 'cursor-pointer hover:bg-surface'}`}>
        <input type="checkbox" checked={comments && !kids} disabled={!!kids} onChange={(e) => setComments(e.target.checked)} className="mt-1 h-4 w-4 accent-[var(--brand)]" />
        <span><span className="flex items-center gap-1.5 text-[14px] font-medium"><Icon.Comment size={15} />{t('details.allowComments')}</span><span className="text-[12px] text-muted">{kids ? t('details.commentsKids') : t('details.commentsHelp')}</span></span>
      </label>
      {(paid || video.membersOnly) && !video.isShort && (
        <label className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 ${membersOnly ? 'border-accent bg-accent-soft' : 'border-line hover:bg-surface'}`}>
          <input type="checkbox" checked={membersOnly} onChange={(e) => setMembersOnly(e.target.checked)} className="mt-1 h-4 w-4 accent-[var(--accent)]" />
          <span><span className="flex items-center gap-1.5 text-[14px] font-medium"><Icon.Lock size={15} />Members only</span>
            <span className="text-[12px] text-muted">Only people who pay for your Space&apos;s membership can watch it. Everyone else sees its picture, title and a Join button.</span></span>
        </label>
      )}
      <fieldset>
        <legend className={label}>{t('details.visibility')}</legend>
        <div className="mt-2 grid gap-2 sm:grid-cols-3">
          {VISIBILITY.map(({ v, label: l, help, Icon: VisIcon }) => (
            <label key={v} className={`flex cursor-pointer gap-3 rounded-xl border p-3 ${visibility === v ? 'border-brand bg-brand-soft' : 'border-line hover:bg-surface'}`}>
              <input type="radio" name="visibility" checked={visibility === v} onChange={() => setVisibility(v)} className="mt-1 h-4 w-4 accent-[var(--brand)]" />
              <span><span className="flex items-center gap-1.5 text-[14px] font-medium"><VisIcon size={15} />{t(l)}</span><span className="text-[12px] text-muted">{t(help)}</span></span>
            </label>
          ))}
        </div>
      </fieldset>
      <div className="flex items-center justify-end gap-4">
        {message && <p role="status" className={`text-[14px] ${message.ok ? 'text-brand' : 'text-danger'}`}>{message.text}</p>}
        <button type="submit" disabled={busy || !title.trim()} className="flex h-10 items-center gap-2 rounded-xl bg-brand px-6 text-[14px] font-semibold text-on-brand hover:opacity-90 disabled:opacity-40">
          {busy && <Icon.Spinner size={16} className="animate-spin" />}{saveLabel ?? t('comments.save')}
        </button>
      </div>
    </form>
  );
}

/** Subtitles per language: upload a .vtt or .srt file; automatic ones (when the server makes them) are marked. */
function Captions({ video, onSaved }: { video: HubVideo; onSaved: (v: HubVideo) => void }) {
  const t = useT();
  const [lang, setLang] = useState<string | null>(video.language ?? null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const caps = video.captions ?? [];
  const upload = async (f: File) => {
    if (!lang) { setMessage({ ok: false, text: t('details.captionLang') }); return; }
    if (f.size > 1024 * 1024) { setMessage({ ok: false, text: t('details.captionSize') }); return; }
    setBusy(true); setMessage(null);
    try {
      const res = await fetch(`/api/hub/videos/${video.id}/captions/${lang}`, { method: 'PUT', body: await f.text(), headers: { 'content-type': f.name.toLowerCase().endsWith('.srt') ? 'application/x-subrip' : 'text/vtt' }, credentials: 'same-origin' });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.message ?? t('details.captionFailed'));
      onSaved(d.video); setMessage({ ok: true, text: t('details.captionsAdded', { lang: languageName(lang) }) });
    } catch (e) { setMessage({ ok: false, text: (e as Error).message }); } finally { setBusy(false); }
  };
  const remove = async (language: string) => {
    setBusy(true); setMessage(null);
    try { const r = await api<{ video: HubVideo }>(`/hub/videos/${video.id}/captions/${language}`, { method: 'DELETE', body: {} }); onSaved(r.video); }
    catch (e) { setMessage({ ok: false, text: (e as Error).message }); } finally { setBusy(false); }
  };
  return (
    <div>
      <p className="text-[14px] font-medium">{t('details.captions')}</p>
      <p className="text-[13px] text-muted">{t('details.captionsHelp')}</p>
      {caps.length > 0 && (
        <ul className="mt-3 divide-y divide-line rounded-xl border border-line">
          {caps.map((c) => (
            <li key={c.language} className="flex items-center gap-3 px-3 py-2.5 text-[14px]">
              <span className="grid h-7 min-w-9 place-items-center rounded-md bg-surface px-1.5 text-[11px] font-extrabold uppercase">{c.language}</span>
              <span className="min-w-0 flex-1"><span className="font-medium">{languageName(c.language)}</span>{c.source === 'AUTO' && <span className="ml-2 rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-semibold text-on-accent-soft">{t('details.automatic')}</span>}<span className="block text-[12px] text-muted">{t('details.lines', { count: c.cues })}</span></span>
              <a href={c.url} target="_blank" rel="noreferrer" className="rounded-lg px-2 py-1 text-[13px] font-semibold text-brand hover:bg-surface">{t('details.view')}</a>
              <button type="button" disabled={busy} onClick={() => remove(c.language)} aria-label={t('details.removeCaptions', { lang: languageName(c.language) })} className="grid h-8 w-8 place-items-center rounded-lg text-muted hover:bg-surface hover:text-danger"><Icon.Trash size={17} /></button>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <div className="min-w-[200px] flex-1"><LanguageSelect id="v-cap-lang" allowEmpty value={lang} onChange={setLang} /></div>
        <button type="button" disabled={busy} onClick={() => file.current?.click()} className="flex h-10 items-center gap-2 rounded-xl border border-line px-4 text-[14px] font-semibold hover:bg-surface disabled:opacity-50">
          {busy ? <Icon.Spinner size={16} className="animate-spin" /> : <Icon.Upload size={18} />}{t('details.addCaptions')}
        </button>
        <input ref={file} type="file" accept=".vtt,.srt,text/vtt,application/x-subrip" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f); e.target.value = ''; }} />
      </div>
      {message && <p role={message.ok ? 'status' : 'alert'} className={`mt-2 text-[13px] ${message.ok ? 'text-brand' : 'text-danger'}`}>{message.text}</p>}
    </div>
  );
}

