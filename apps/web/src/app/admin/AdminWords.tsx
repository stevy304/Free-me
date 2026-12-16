'use client';

import { useEffect, useMemo, useState } from 'react';
import * as Icon from '@/components/icons';
import { api } from '@/lib/client-api';
import { builtIn, LANGS, type Key, type Lang, type TextOverrides } from '@/i18n';
import { en } from '@/i18n/en';

const KEYS = Object.keys(en) as Key[];
const PAGE = 60;
/** The {placeholders} of a text, sorted: a changed wording must keep them, or numbers and names disappear. */
const vars = (s: string) => (s.match(/\{[a-zA-Z]+\}/g) ?? []).sort().join(' ');

/**
 * Administration → Words: change any word of the interface in any language without a release. Find "Moments" in
 * Kinyarwanda, type another word, save: every visitor sees it within 30 seconds. Reset puts the built-in word back.
 */
export function AdminWords() {
  const [lang, setLang] = useState<Lang>('rw');
  const [query, setQuery] = useState('');
  const [onlyChanged, setOnlyChanged] = useState(false);
  const [saved, setSaved] = useState<TextOverrides | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [shown, setShown] = useState(PAGE);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => { api<{ texts: TextOverrides }>('/admin/texts').then((r) => setSaved(r.texts)).catch((e) => setError((e as Error).message)); }, []);
  useEffect(() => { setDrafts({}); setShown(PAGE); }, [lang]);
  useEffect(() => { setShown(PAGE); }, [query, onlyChanged]);

  const changed = saved?.[lang] ?? {};
  const current = (k: Key) => changed[k] ?? builtIn(lang, k);
  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return KEYS.filter((k) => {
      if (onlyChanged && !(k in changed)) return false;
      if (!q) return true;
      return k.toLowerCase().includes(q) || current(k).toLowerCase().includes(q) || en[k].toLowerCase().includes(q) || builtIn(lang, k).toLowerCase().includes(q);
    });
  }, [query, onlyChanged, lang, saved]); // eslint-disable-line react-hooks/exhaustive-deps

  const pending = Object.entries(drafts).filter(([k, v]) => v.trim() !== current(k as Key));
  const broken = pending.filter(([k, v]) => vars(v) !== vars(builtIn(lang, k as Key)));

  const send = async (changes: Array<{ key: string; value: string | null }>, message: string) => {
    setBusy(true); setError(null); setNotice(null);
    try {
      const r = await api<{ texts: TextOverrides }>('/admin/texts', { method: 'PUT', body: { changes: changes.map((c) => ({ lang, ...c })) } });
      setSaved(r.texts);
      setDrafts((d) => { const next = { ...d }; for (const c of changes) delete next[c.key]; return next; });
      setNotice(message);
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };
  const saveAll = () => {
    if (broken.length) { setError(`Keep the {…} parts in: ${broken.map(([k]) => k).slice(0, 5).join(', ')}. They are replaced by numbers or names.`); return; }
    // Typing the built-in wording back is the same as Reset.
    void send(pending.map(([key, v]) => ({ key, value: v.trim() === builtIn(lang, key as Key) ? null : v.trim() })), `${pending.length} ${pending.length === 1 ? 'word' : 'words'} saved. Visitors see the change within 30 seconds.`);
  };
  const replaceAll = () => {
    if (!from.trim()) return;
    const next: Record<string, string> = { ...drafts };
    let n = 0;
    for (const k of rows) {
      const base = drafts[k] ?? current(k);
      if (base.includes(from)) { next[k] = base.split(from).join(to); n++; }
    }
    setDrafts(next);
    setNotice(n ? `“${from}” replaced in ${n} ${n === 1 ? 'text' : 'texts'}. Check them, then Save.` : `“${from}” is not in these results.`);
  };
  const langName = LANGS.find((l) => l.code === lang)!.name;

  return (
    <section className="mt-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-[22px] font-semibold tracking-tight">Words</h2>
          <p className="mt-1 max-w-2xl text-[14px] text-muted">Change any word people read in the app, in any language. Search for it, type the new word, save. Visitors see it within 30 seconds; <b>Reset</b> puts the original back.</p>
        </div>
        <div role="tablist" aria-label="Language" className="flex rounded-xl bg-surface p-1">
          {LANGS.map((l) => (
            <button key={l.code} type="button" role="tab" aria-selected={lang === l.code} onClick={() => setLang(l.code)}
              className={`rounded-lg px-3 py-1.5 text-[13px] font-semibold transition ${lang === l.code ? 'bg-bg text-ink shadow-sm' : 'text-muted hover:text-ink'}`}>{l.name}</button>
          ))}
        </div>
      </div>

      <div className="mt-4 grid gap-3 rounded-2xl border border-line bg-bg p-4 lg:grid-cols-[1fr_auto]">
        <label className="flex h-11 items-center gap-2 rounded-xl bg-surface px-3 focus-within:ring-2 focus-within:ring-brand">
          <Icon.Search size={18} className="text-muted" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={`Find a word, e.g. Moments (${langName} or English)`} aria-label="Find a word"
            className="h-full w-full bg-transparent text-[15px] outline-none placeholder:text-faint" />
          {query && <button type="button" onClick={() => setQuery('')} aria-label="Clear" className="rounded-full p-1 text-muted hover:text-ink"><Icon.Close size={16} /></button>}
        </label>
        <label className="flex items-center gap-2 text-[14px] text-muted">
          <input type="checkbox" checked={onlyChanged} onChange={(e) => setOnlyChanged(e.target.checked)} className="h-4 w-4 accent-[var(--brand)]" />
          Only changed ({Object.keys(changed).length})
        </label>
        <div className="flex flex-wrap items-center gap-2 lg:col-span-2">
          <span className="text-[13px] font-semibold text-muted">Replace in these results:</span>
          <input value={from} onChange={(e) => setFrom(e.target.value)} placeholder="Moments" aria-label="Replace"
            className="h-9 w-36 rounded-lg border border-line bg-bg px-2 text-[14px] outline-none focus:border-brand" />
          <Icon.ChevronRight size={16} className="text-faint" />
          <input value={to} onChange={(e) => setTo(e.target.value)} placeholder="new word" aria-label="With"
            className="h-9 w-36 rounded-lg border border-line bg-bg px-2 text-[14px] outline-none focus:border-brand" />
          <button type="button" onClick={replaceAll} disabled={!from.trim()} className="h-9 rounded-lg bg-surface px-3 text-[13px] font-semibold hover:bg-surface-hover disabled:opacity-50">Replace</button>
        </div>
      </div>

      {error && <p role="alert" className="mt-3 rounded-xl bg-danger/10 px-4 py-3 text-[14px] text-danger">{error}</p>}
      {notice && <p role="status" className="mt-3 rounded-xl bg-brand/10 px-4 py-3 text-[14px] text-brand">{notice}</p>}

      {!saved && !error ? <p className="mt-6 flex items-center gap-2 text-muted"><Icon.Spinner size={18} />Loading…</p> : (
        <>
          <p className="mt-4 text-[13px] text-muted">{rows.length} {rows.length === 1 ? 'text' : 'texts'}</p>
          <ul className="mt-2 divide-y divide-line overflow-hidden rounded-2xl border border-line bg-bg">
            {rows.slice(0, shown).map((k) => {
              const value = drafts[k] ?? current(k);
              const isChanged = k in changed;
              const dirty = k in drafts && drafts[k].trim() !== current(k);
              const bad = dirty && vars(drafts[k]) !== vars(builtIn(lang, k));
              return (
                <li key={k} className={`grid gap-2 px-4 py-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_9.5rem] md:items-center ${dirty ? 'bg-brand/5' : ''}`}>
                  <div className="min-w-0">
                    <p className="truncate font-mono text-[12px] text-faint" title={k}>{k}</p>
                    {lang !== 'en' && <p className="mt-0.5 line-clamp-2 text-[13px] text-muted" title={en[k]}>EN: {en[k]}</p>}
                    {isChanged && <p className="mt-0.5 line-clamp-1 text-[12px] text-faint" title={builtIn(lang, k)}>Original: {builtIn(lang, k)}</p>}
                  </div>
                  <div>
                    {value.length > 60
                      ? <textarea value={value} rows={2} onChange={(e) => setDrafts((d) => ({ ...d, [k]: e.target.value }))} aria-label={k}
                          className={`w-full resize-y rounded-lg border bg-bg px-3 py-2 text-[14px] outline-none focus:border-brand ${bad ? 'border-danger' : 'border-line'}`} />
                      : <input value={value} onChange={(e) => setDrafts((d) => ({ ...d, [k]: e.target.value }))} aria-label={k}
                          className={`h-10 w-full rounded-lg border bg-bg px-3 text-[14px] outline-none focus:border-brand ${bad ? 'border-danger' : 'border-line'}`} />}
                    {bad && <p className="mt-1 text-[12px] text-danger">Keep {vars(builtIn(lang, k)) || 'no {…} parts'}: they are filled in with numbers or names.</p>}
                  </div>
                  <div className="flex items-center gap-2 md:justify-end">
                    {isChanged && <span className="rounded-full bg-accent/15 px-2 py-0.5 text-[11px] font-semibold text-accent">Changed</span>}
                    {dirty && <button type="button" onClick={() => setDrafts((d) => { const n = { ...d }; delete n[k]; return n; })} className="rounded-lg px-2 py-1 text-[13px] text-muted hover:text-ink">Undo</button>}
                    {isChanged && !dirty && <button type="button" disabled={busy} onClick={() => void send([{ key: k, value: null }], `“${k}” is back to the original.`)} className="rounded-lg px-2 py-1 text-[13px] font-semibold text-muted hover:bg-surface hover:text-ink">Reset</button>}
                  </div>
                </li>
              );
            })}
            {!rows.length && <li className="px-4 py-10 text-center text-[14px] text-muted">No text contains “{query}”.</li>}
          </ul>
          {rows.length > shown && <button type="button" onClick={() => setShown((n) => n + PAGE)} className="mt-3 h-10 w-full rounded-xl bg-surface text-[14px] font-semibold hover:bg-surface-hover">Show more ({rows.length - shown})</button>}
        </>
      )}

      {pending.length > 0 && (
        <div className="sticky bottom-24 z-20 mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-ink px-4 py-3 text-bg shadow-lg md:bottom-4">
          <p className="text-[14px] font-semibold">{pending.length} unsaved {pending.length === 1 ? 'change' : 'changes'} in {langName}</p>
          <div className="flex gap-2">
            <button type="button" onClick={() => setDrafts({})} className="h-9 rounded-lg px-3 text-[14px] font-semibold opacity-80 hover:opacity-100">Discard</button>
            <button type="button" onClick={saveAll} disabled={busy} className="h-9 rounded-lg bg-brand px-4 text-[14px] font-semibold text-on-brand hover:bg-brand-strong disabled:opacity-60">{busy ? 'Saving…' : 'Save'}</button>
          </div>
        </div>
      )}
    </section>
  );
}
