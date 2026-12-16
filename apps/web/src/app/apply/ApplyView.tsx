'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { inputClass } from '@/components/Pickers';
import { useShell } from '@/components/shell/ShellContext';
import { api } from '@/lib/client-api';

interface Application { status: 'PENDING' | 'APPROVED' | 'REJECTED'; about: string; links: string | null; country: string | null; reviewNote: string | null }
interface State { approvalRequired: boolean; canUpload: boolean; application: Application | null }

/** Uploading is by invitation or after our team approves an application: this page does both. */
export function ApplyView() {
  const { t, viewer } = useShell();
  const [state, setState] = useState<State | null>(null);
  const [about, setAbout] = useState('');
  const [links, setLinks] = useState('');
  const [country, setCountry] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => { try { setState(await api<State>('/creators/application')); } catch (e) { setError((e as Error).message); } }, []);
  useEffect(() => { void load(); }, [load]);

  const run = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true); setError(null); setMsg(null);
    try { await fn(); setMsg(done); await load(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };
  const send = (e: FormEvent) => { e.preventDefault(); void run(() => api('/creators/application', { body: { about, links: links || undefined, country: country || undefined } }), t('apply.sent')); };
  const redeem = (e: FormEvent) => { e.preventDefault(); void run(async () => { await api('/creators/redeem', { body: { code } }); window.location.reload(); }, t('apply.welcome')); };

  const app = state?.application ?? null;
  return (
    <main className="mx-auto max-w-xl px-4 py-8">
      <h1 className="font-display text-[28px] font-extrabold">{t('apply.title')}</h1>
      <p className="mt-2 text-[15px] text-muted">{t('apply.intro')}</p>
      {msg && <p role="status" className="mt-4 rounded-xl bg-brand-soft px-4 py-3 text-[14px] text-brand">{msg}</p>}
      {error && <p role="alert" className="mt-4 rounded-xl bg-danger/10 px-4 py-3 text-[14px] text-danger">{error}</p>}

      {state?.canUpload ? (
        <div className="mt-6 rounded-2xl border border-line p-5">
          <p className="font-semibold">{t('apply.canUpload')}</p>
          <Link href={viewer?.channel ? '/hub' : '/channel/create'} className="mt-3 inline-flex h-10 items-center rounded-xl bg-brand px-5 text-[14px] font-semibold text-on-brand">{viewer?.channel ? t('apply.openHub') : t('apply.makeSpace')}</Link>
        </div>
      ) : state && (
        <>
          {app?.status === 'PENDING' && <p className="mt-6 rounded-2xl bg-surface px-4 py-3 text-[15px]">{t('apply.pending')}</p>}
          {app?.status === 'REJECTED' && (
            <p className="mt-6 rounded-2xl bg-danger/10 px-4 py-3 text-[15px] text-danger">{t('apply.rejected')}{app.reviewNote ? ` ${t('apply.reason', { note: app.reviewNote })}` : ''}</p>
          )}
          {app?.status !== 'PENDING' && (
            <form onSubmit={send} className="mt-6 space-y-3">
              <label className="block text-[14px] font-semibold">{t('apply.about')}
                <textarea required minLength={20} maxLength={1000} rows={4} value={about} onChange={(e) => setAbout(e.target.value)} className={`${inputClass} mt-1`} />
                <span className="text-[13px] font-normal text-muted">{t('apply.aboutHint')}</span>
              </label>
              <label className="block text-[14px] font-semibold">{t('apply.links')}
                <textarea maxLength={1000} rows={2} value={links} onChange={(e) => setLinks(e.target.value)} className={`${inputClass} mt-1`} />
              </label>
              <label className="block text-[14px] font-semibold">{t('apply.country')}
                <input maxLength={2} value={country} onChange={(e) => setCountry(e.target.value.toUpperCase())} placeholder="RW" className={`${inputClass} mt-1 max-w-[6rem]`} />
              </label>
              <button type="submit" disabled={busy} className="h-10 rounded-xl bg-brand px-5 text-[14px] font-semibold text-on-brand disabled:opacity-60">{app ? t('apply.sendAgain') : t('apply.send')}</button>
            </form>
          )}
          <form onSubmit={redeem} className="mt-8 border-t border-line pt-6">
            <h2 className="text-[16px] font-semibold">{t('apply.codeTitle')}</h2>
            <div className="mt-2 flex flex-wrap gap-2">
              <input aria-label={t('apply.code')} required value={code} onChange={(e) => setCode(e.target.value)} placeholder="FM-XXXX-XXXX-XXXX" autoComplete="off" className={`${inputClass} max-w-xs`} />
              <button type="submit" disabled={busy} className="h-10 rounded-xl border border-line px-5 text-[14px] font-semibold disabled:opacity-60">{t('apply.redeem')}</button>
            </div>
          </form>
        </>
      )}
    </main>
  );
}
