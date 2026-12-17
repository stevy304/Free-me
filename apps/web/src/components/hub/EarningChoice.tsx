'use client';

import { useEffect, useState, type ReactNode } from 'react';
import * as Icon from '@/components/icons';
import { api } from '@/lib/client-api';
import { charge, money, usd } from '@/lib/money';
import { useShell } from '@/components/shell/ShellContext';
import type { Plans, SpaceMembershipInfo } from '@/lib/types';

const PRICES = [100, 200, 300, 500, 1000];
/** Weekly pass prices in US cents (about 300, 400 and 500 RWF); 0 sells no weekly pass. */
const WEEK_PRICES = [0, 20, 28, 35];

/**
 * Creator Hub → Money: how the Space earns. Free: the community pool (watch time, Sparks, views), ads and the Plus
 * share. Paid: viewers buy a monthly membership for members-only videos, and the money goes to the creator's balance.
 */
export function EarningChoice({ onChanged }: { onChanged?: () => void }) {
  const { viewer, locale } = useShell();
  const handle = viewer?.channel?.handle;
  const [info, setInfo] = useState<SpaceMembershipInfo | null>(null);
  const [mode, setMode] = useState<'FREE' | 'PAID'>('FREE');
  const [price, setPrice] = useState(200);
  const [custom, setCustom] = useState('');
  const [week, setWeek] = useState(20);
  const [plans, setPlans] = useState<Plans | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState('');

  useEffect(() => {
    if (!handle) return;
    api<SpaceMembershipInfo>(`/spaces/${encodeURIComponent(handle)}/membership`).then((m) => {
      setInfo(m); setMode(m.mode);
      if (m.mode === 'PAID') setWeek(m.weekUsdCents ?? 0);
      if (m.priceUsdCents) { setPrice(m.priceUsdCents); if (!PRICES.includes(m.priceUsdCents)) setCustom((m.priceUsdCents / 100).toFixed(2)); }
    }).catch((e) => setError((e as Error).message));
    api<Plans>('/billing/plans').then(setPlans).catch(() => undefined);
  }, [handle]);
  if (!handle || !info) return error ? <p role="alert" className="text-[14px] text-danger">{error}</p> : null;

  const chosenPrice = custom ? Math.round(Number(custom) * 100) : price;
  const changed = mode !== info.mode || (mode === 'PAID' && (chosenPrice !== info.priceUsdCents || (week || null) !== info.weekUsdCents));
  const momo = plans?.methods.find((m) => m.name === 'mtn_momo') ?? plans?.methods.find((m) => m.currency !== 'USD');
  const local = (cents: number) => momo ? money(charge(cents, momo), momo.currency, locale) : usd(cents, locale);
  const save = async () => {
    if (mode === 'FREE' && info.mode === 'PAID' && !window.confirm('Make your Space free? Members-only videos become free for everyone, and you can join the community pool again.')) return;
    if (mode === 'PAID' && info.mode === 'FREE' && !window.confirm('Make your Space paid? It leaves the community pool and the ads share. Your Moments and other videos stay free; you choose which videos are for members.')) return;
    setBusy(true); setError(''); setSaved('');
    try {
      const m = await api<SpaceMembershipInfo>('/channels/mine/earning', { method: 'PUT', body: mode === 'PAID' ? { mode, priceUsdCents: chosenPrice, weekUsdCents: week || null } : { mode } });
      setInfo(m); setSaved(m.mode === 'PAID' ? 'Your Space is paid. Mark videos as Members only in their details.' : 'Your Space is free.'); onChanged?.();
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };

  const card = (value: 'FREE' | 'PAID', title: string, lines: string[], icon: ReactNode) => {
    const on = mode === value;
    return (
      <button type="button" role="radio" aria-checked={on} onClick={() => { setMode(value); setSaved(''); }}
        className={`relative flex h-full flex-col rounded-2xl border-2 p-4 text-left transition ${on ? value === 'PAID' ? 'border-accent bg-accent-soft' : 'border-brand bg-brand-soft' : 'border-line hover:border-muted'}`}>
        <span className="flex items-center gap-2 text-[16px] font-bold text-ink">{icon}{title}{info.mode === value && <span className="ml-auto rounded-full bg-elevated px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-muted">Current</span>}</span>
        <ul className="mt-2 space-y-1 text-[13px] text-muted">{lines.map((l) => <li key={l} className="flex gap-1.5"><Icon.Check size={14} className="mt-0.5 shrink-0" />{l}</li>)}</ul>
      </button>
    );
  };

  return (
    <section aria-labelledby="earning-title" className="rounded-2xl border border-line bg-elevated p-5">
      <h2 id="earning-title" className="text-[18px] font-semibold">How your Space earns</h2>
      <p className="mt-1 text-[14px] text-muted">Choose one. You can change it later.</p>
      <div role="radiogroup" aria-label="How your Space earns" className="mt-4 grid gap-3 md:grid-cols-2">
        {card('FREE', 'Free for everyone', ['Everyone watches everything, free', 'Earn from the community pool: watch time, Sparks and views', 'Ads on long videos and the Plus share (when you join the programme)'], <Icon.Globe size={18} />)}
        {card('PAID', 'Paid membership', ['Viewers pay by the week or month for your members-only videos', info.feeBps ? `You keep ${100 - info.feeBps / 100}% — straight to your balance here` : 'You keep 100% — straight to your balance here', 'Your Moments stay free, so new people still find you'], <Icon.Lock size={18} />)}
      </div>

      {mode === 'PAID' && (
        <div className="mt-4 rounded-2xl bg-surface p-4">
          <p className="text-[14px] font-semibold">Monthly price</p>
          <div role="radiogroup" aria-label="Monthly price" className="mt-2 flex flex-wrap gap-2">
            {PRICES.map((c) => <button key={c} type="button" role="radio" aria-checked={!custom && price === c} onClick={() => { setPrice(c); setCustom(''); }}
              className={`h-10 rounded-xl border px-4 text-[14px] font-semibold ${!custom && price === c ? 'border-accent bg-accent-soft' : 'border-line bg-elevated'}`}>{usd(c, locale)}</button>)}
            <label className="flex h-10 items-center gap-1 rounded-xl border border-line bg-elevated px-3 text-[14px]">$<input inputMode="decimal" value={custom} onChange={(e) => setCustom(e.target.value.replace(/[^\d.]/g, '').slice(0, 5))} placeholder="Other" aria-label="Other price in US dollars" className="w-16 bg-transparent outline-none" /></label>
          </div>
          <p className="mt-2 text-[12px] text-muted">$0.50 to $50 a month. Paid by MoMo, Airtel Money or card, no auto-renewal.</p>
          <p className="mt-4 text-[14px] font-semibold">Weekly pass</p>
          <div role="radiogroup" aria-label="Weekly pass" className="mt-2 flex flex-wrap gap-2">
            {WEEK_PRICES.map((c) => <button key={c} type="button" role="radio" aria-checked={week === c} disabled={c > 0 && c >= chosenPrice} onClick={() => setWeek(c)}
              className={`h-10 rounded-xl border px-4 text-[14px] font-semibold tabular-nums disabled:opacity-40 ${week === c ? 'border-accent bg-accent-soft' : 'border-line bg-elevated'}`}>{c ? local(c) : 'None'}</button>)}
          </div>
          <p className="mt-2 text-[12px] text-muted">7 days for a small MoMo payment. Good for series fans.</p>
          {!info.owner?.payoutReviewed && <p className="mt-3 flex items-start gap-2 rounded-xl bg-accent-soft p-3 text-[13px]"><Icon.Warning size={16} className="mt-0.5 shrink-0" />Add your MoMo payout account below and have it reviewed first: that is where members&apos; money goes.</p>}
        </div>
      )}

      {info.mode === 'PAID' && info.owner && (
        <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
          <div className="rounded-2xl bg-surface p-3"><dt className="text-[12px] text-muted">Members now</dt><dd className="mt-0.5 text-[22px] font-bold tabular-nums">{info.owner.members ?? 0}</dd></div>
          <div className="rounded-2xl bg-surface p-3"><dt className="text-[12px] text-muted">You get per member a month</dt><dd className="mt-0.5 text-[22px] font-bold tabular-nums">{usd(info.owner.creatorCentsPerMonth ?? 0, locale)}</dd></div>
          <div className="col-span-2 rounded-2xl bg-surface p-3 sm:col-span-1"><dt className="text-[12px] text-muted">Members-only videos</dt><dd className="mt-0.5 text-[22px] font-bold tabular-nums">{info.membersOnlyVideos}</dd></div>
        </dl>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button type="button" disabled={!changed || busy || (mode === 'PAID' && (!(chosenPrice >= 50 && chosenPrice <= 5000) || (week > 0 && week >= chosenPrice)))} onClick={() => void save()}
          className="flex h-10 items-center gap-2 rounded-xl bg-brand px-5 text-[14px] font-semibold text-on-brand hover:bg-brand-strong disabled:opacity-50">
          {busy && <Icon.Spinner size={16} className="animate-spin" />}{mode === 'PAID' ? info.mode === 'PAID' ? 'Save price' : 'Make my Space paid' : 'Make my Space free'}
        </button>
        {saved && <p role="status" className="text-[14px] text-brand">{saved}</p>}
        {error && <p role="alert" className="text-[14px] text-danger">{error}</p>}
      </div>
      <p className="mt-3 text-[12px] text-muted">Membership money shows as <b>pending</b> in your balance until the payment is settled, then you can withdraw it to MoMo like any other earnings.</p>
    </section>
  );
}
