'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import * as Icon from '@/components/icons';
import { api } from '@/lib/client-api';
import type { Payment, Plans, SpaceMembershipInfo } from '@/lib/types';
import { usd } from '@/lib/money';
import { useShell } from '@/components/shell/ShellContext';
import { PayPanel, usePaymentWatch } from './PayPanel';

const monthsLabel = (m: number) => m === 1 ? '1 month' : m === 12 ? '1 year' : `${m} months`;

/**
 * Join a paid Space: a button that opens a sheet (bottom sheet on phones, dialog on computers) with the plan length
 * and the payment. The money goes to the creator's balance; members watch the members-only videos until it ends.
 * `compact`: the small form used on the watch page's lock screen.
 */
export function JoinSpace({ handle, name, onJoined, compact = false }: { handle: string; name: string; onJoined?: () => void; compact?: boolean }) {
  const { viewer, locale } = useShell();
  const [info, setInfo] = useState<SpaceMembershipInfo | null>(null);
  const [plans, setPlans] = useState<Plans | null>(null);
  const [open, setOpen] = useState(false);
  const [months, setMonths] = useState(1);
  const [pending, setPending] = useState<Payment | null>(null);
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');
  const storageKey = `membership:${viewer?.user.id}:${handle}:${months}`;
  const settled = async (p: Payment) => {
    setPending(null); sessionStorage.removeItem(storageKey);
    if (p.status !== 'SUCCEEDED') { setError(p.failureReason ?? 'This payment was not completed.'); return; }
    setDone(true);
    setInfo(await api<SpaceMembershipInfo>(`/spaces/${encodeURIComponent(handle)}/membership`).catch(() => info));
    onJoined?.();
  };
  const { watch } = usePaymentWatch((p) => { void settled(p); });

  useEffect(() => {
    let active = true;
    (async () => {
      const a = await api<SpaceMembershipInfo>(`/spaces/${encodeURIComponent(handle)}/membership`);
      if (!active) return;
      setInfo(a);
      if (a.mode !== 'PAID' || a.owner) return;
      setPlans(await api<Plans>('/billing/plans'));
      const q = new URLSearchParams(window.location.search);
      if (q.get('join')) setOpen(true);
      if (!viewer) return;
      // Back from a card checkout, or a payment still waiting: pick it up again.
      const returned = q.get('payment');
      const r = returned ? { payments: [(await api<{ payment: Payment }>(`/billing/payments/${encodeURIComponent(returned)}`)).payment] } : await api<{ payments: Payment[] }>('/billing/me');
      const p = r.payments.find((x) => x.purpose === 'SPACE_MEMBERSHIP' && (x.id === returned || x.status === 'PENDING'));
      if (!active || !p) return;
      setOpen(true);
      if (p.status === 'PENDING') { setPending(p); watch(p); } else void settled(p);
    })().catch((e) => { if (active) setError((e as Error).message); });
    return () => { active = false; };
  }, [handle, viewer?.user.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && !pending) setOpen(false); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [open, pending]);

  if (!info || info.mode !== 'PAID' || info.owner || !info.priceUsdCents) return null;
  const price = info.priceUsdCents;
  const until = info.member ? new Date(info.member.until).toLocaleDateString(locale, { day: 'numeric', month: 'long', year: 'numeric' }) : null;

  const button = info.member
    ? <button onClick={() => setOpen(true)} className={`facet-sm inline-flex ${compact ? 'h-11 px-5' : 'h-10 px-4'} items-center gap-2 border border-accent bg-accent-soft text-[14px] font-semibold text-ink`}><Icon.Check size={17} />Member</button>
    : <button onClick={() => setOpen(true)} disabled={!info.open} className={`facet-sm inline-flex ${compact ? 'h-11 px-5 text-[15px]' : 'h-10 px-4 text-[14px]'} items-center gap-2 bg-accent font-bold text-[#1b1410] shadow-[0_6px_18px_-8px_var(--accent)] transition hover:brightness-105 disabled:opacity-50`}>
        <Icon.Lock size={17} strokeWidth={2.2} />Join · {usd(price, locale)}/mo
      </button>;

  return <>
    {button}
    {open && <div className="fixed inset-0 z-[80] flex items-end justify-center bg-[rgb(20_17_15/0.55)] backdrop-blur-sm sm:items-center" onClick={() => !pending && setOpen(false)}>
      <div role="dialog" aria-modal="true" aria-labelledby="join-title" onClick={(e) => e.stopPropagation()}
        className="max-h-[92dvh] w-full overflow-y-auto rounded-t-[28px] bg-elevated p-5 text-left text-ink pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl sm:max-w-[440px] sm:rounded-[28px] sm:p-7">
        <div className="mx-auto mb-4 h-1.5 w-10 rounded-full bg-line sm:hidden" aria-hidden="true" />
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[12px] font-bold uppercase tracking-[0.14em] text-accent">Membership</p>
            <h2 id="join-title" className="mt-1 font-display text-[22px] font-extrabold leading-tight">{info.member ? `You are a member of ${name}` : `Join ${name}`}</h2>
          </div>
          <button aria-label="Close" disabled={!!pending} onClick={() => setOpen(false)} className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-surface hover:bg-surface-hover disabled:opacity-40"><Icon.Close size={18} /></button>
        </div>
        <ul className="mt-4 space-y-2 text-[14px] text-muted">
          <li className="flex gap-2"><Icon.Play size={17} className="mt-0.5 shrink-0 text-ink" />Watch {info.membersOnlyVideos > 1 ? `all ${info.membersOnlyVideos} members-only videos` : info.membersOnlyVideos === 1 ? 'the members-only video' : 'every members-only video'} and the ones still to come.</li>
          <li className="flex gap-2"><Icon.Wallet size={17} className="mt-0.5 shrink-0 text-ink" />{info.feeBps ? `${100 - info.feeBps / 100}% of what you pay` : 'What you pay'} goes to the creator.</li>
          <li className="flex gap-2"><Icon.Clock size={17} className="mt-0.5 shrink-0 text-ink" />Paid ahead, no automatic renewal: you choose when to renew.</li>
        </ul>
        {done && <p role="status" className="mt-4 rounded-2xl bg-brand-soft p-3 text-[14px] font-medium text-brand">Welcome in! Your membership is active{until ? ` until ${until}` : ''}.</p>}
        {info.member && !done && <p className="mt-4 rounded-2xl bg-surface p-3 text-[14px]">Active until <strong>{until}</strong>. Add more time below.</p>}
        {!info.open ? <p className="mt-4 text-[14px] text-muted">This Space is not taking new members right now.</p>
          : !plans ? null
          : !plans.methods.length ? <p className="mt-4 text-[14px] text-muted">Payments are temporarily unavailable.</p>
          : !viewer ? <Link href={`/login?returnTo=${encodeURIComponent(`/@${handle}?join=1`)}`} className="facet-sm mt-5 flex h-11 items-center justify-center bg-brand font-semibold text-on-brand">Sign in to join</Link>
          : <>
            <div role="radiogroup" aria-label="How long" className="mt-5 grid grid-cols-3 gap-2">
              {info.months.map((m) => {
                const on = months === m;
                return <button key={m} role="radio" aria-checked={on} disabled={!!pending} onClick={() => { setMonths(m); setError(''); }}
                  className={`rounded-2xl border-2 p-3 text-left transition ${on ? 'border-accent bg-accent-soft' : 'border-line hover:border-muted'}`}>
                  <span className="block text-[13px] text-muted">{monthsLabel(m)}</span>
                  <span className="mt-0.5 block text-[17px] font-bold text-ink">{usd(price * m, locale)}</span>
                </button>;
              })}
            </div>
            <div className="mt-4">
              <PayPanel key={pending?.id ?? months} usdCents={price * months} plans={plans} pending={pending} label={info.member ? 'Add time' : 'Join'} onPaid={(p) => { void settled(p); }} start={async (method, phone) => {
                let requestId = sessionStorage.getItem(storageKey);
                if (!requestId) { requestId = crypto.randomUUID(); sessionStorage.setItem(storageKey, requestId); }
                const r = await api<{ payment: Payment }>(`/spaces/${encodeURIComponent(handle)}/membership`, { body: { method, phone, months, requestId } });
                if (r.payment.status === 'PENDING') setPending(r.payment); else void settled(r.payment);
                return r.payment;
              }} />
            </div>
          </>}
        {error && <p role="alert" className="mt-3 text-[14px] text-danger">{error}</p>}
      </div>
    </div>}
  </>;
}
