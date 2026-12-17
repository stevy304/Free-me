'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import * as Icon from '@/components/icons';
import { VerifiedBadge } from '@/components/VerifiedBadge';
import { PayPanel, usePaymentWatch } from '@/components/billing/PayPanel';
import { api } from '@/lib/client-api';
import { charge, money, usd } from '@/lib/money';
import type { Payment, PlanPrice, Plans } from '@/lib/types';
import { useShell } from '@/components/shell/ShellContext';

interface Me {
  plans: {
    plus: { active: boolean; until: string | null; via: 'plus' | 'family' | 'family_member' | 'premium' | null };
    family: { active: boolean; until: string | null; memberOf: { email: string | null; until: string | null } | null };
    creatorPass: { active: boolean; until: string | null };
  };
  premium: { active: boolean };
}
interface Family { holder: { active: boolean; until: string | null; seats: number; members: Array<{ id: string; email: string; name: string | null }> }; memberOf: { email: string | null; until: string | null } | null }
type Buyable = 'plus' | 'family';

/** All plans in one place: compare, buy Plus or Family & TV here, and manage the family. */
export function PlansView({ signedIn }: { signedIn: boolean }) {
  const { locale, t } = useShell();
  const router = useRouter();
  const params = useSearchParams();
  const [plans, setPlans] = useState<Plans | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [family, setFamily] = useState<Family | null>(null);
  const [choice, setChoice] = useState<Buyable | null>(null);
  const [length, setLength] = useState('m1'); // d1, d7 (Plus by the day or the week) or m1, m3, m6, m12
  const [email, setEmail] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setPlans(await api<Plans>('/billing/plans'));
      if (signedIn) { const [m, f] = await Promise.all([api<Me>('/billing/me'), api<Family>('/billing/family')]); setMe(m); setFamily(f); }
    } catch (e) { setError((e as Error).message); }
  }, [signedIn]);
  useEffect(() => { void load(); }, [load]);

  const paid = useCallback((p: Payment) => {
    if (p.status === 'SUCCEEDED') { setNotice(p.purpose === 'FAMILY' ? t('plans.familyActive') : t('plans.plusActive')); setChoice(null); void load(); router.refresh(); }
    else setError(p.failureReason ?? t('plans.failed'));
  }, [load, router, t]);
  const { watching, watch } = usePaymentWatch(paid);
  useEffect(() => {
    const id = params.get('payment');
    if (id && signedIn && !watching) api<{ payment: Payment }>(`/billing/payments/${id}`).then((r) => (r.payment.status === 'PENDING' ? watch(r.payment) : paid(r.payment))).catch(() => undefined);
  }, [params]); // eslint-disable-line react-hooks/exhaustive-deps

  const familyCall = async (fn: () => Promise<Family>) => { setError(null); try { setFamily(await fn()); setEmail(''); } catch (e) { setError((e as Error).message); } };
  const choose = (k: Buyable) => { if (!signedIn) { router.push('/login?returnTo=/plans'); return; } setChoice(k); setLength('m1'); setError(null); };

  if (!plans) return error ? <p role="alert" className="mx-auto mt-10 max-w-xl rounded-xl bg-danger/10 px-4 py-3 text-danger">{error}</p> : <Icon.Spinner className="mx-auto mt-16 animate-spin text-muted" />;
  const until = (d: string | null) => (d ? new Date(d).toLocaleDateString(locale, { day: 'numeric', month: 'long', year: 'numeric' }) : '');
  // Mobile money charges in francs (or another local currency): show that amount, the one people will pay.
  const local = plans.methods.find((m) => m.currency !== 'USD' && (m.name === 'mtn_momo' || m.name === 'airtel_money')) ?? plans.methods.find((m) => m.currency !== 'USD');
  const price = (p: PlanPrice | undefined, per: string) => p && (
    <p className="mt-2"><b className="font-display text-[26px] font-extrabold">{local && p.country ? money(charge(p.usdCents, local), local.currency, locale) : usd(p.usdCents, locale)}</b> <span className="text-[14px] text-muted">{per}</span>
      {local && !p.country && <span className="block text-[12px] text-muted">{t('plans.byMobileMoney', { amount: money(charge(p.usdCents, local), local.currency, locale) })}</span>}
      {p.country && p.standardUsdCents && <span className="block text-[12px] text-muted">{t('plans.yourPrice', { country: region(p.country, locale), price: usd(p.standardUsdCents, locale) })}</span>}</p>
  );
  const amount = (cents: number, p: PlanPrice) => (local && p.country ? money(charge(cents, local), local.currency, locale) : usd(cents, locale));
  const status = (active: boolean, text: string) => active && <p className="mt-2 inline-flex items-center gap-1 rounded-full bg-brand-soft px-2.5 py-0.5 text-[12px] font-semibold text-brand"><Icon.CheckCircle size={14} filled />{text}</p>;
  const buying = choice && plans[choice];
  // Day and week (Plus only), then months; the API gives each length's total (a year costs ten months).
  const lengths = buying ? [...(buying.days ?? []).map((d) => `d${d}`), ...buying.months.map((m) => `m${m}`)] : [];
  const totalOf = (k: string) => buying?.prices?.[k] ?? (buying ? buying.usdCents * (k.startsWith('m') ? Number(k.slice(1)) : 1) : 0);
  const lengthName = (k: string) => {
    const n = Number(k.slice(1));
    if (k === 'd1') return t('plans.day');
    if (k === 'd7') return t('plans.week');
    return n === 12 ? t('plans.year') : t(n === 1 ? 'plans.month.one' : 'plans.month.other', { count: n });
  };

  return (
    <div className="mx-auto max-w-6xl px-4 pb-16 pt-6 sm:px-6">
      <h1 className="font-display text-[32px] font-extrabold">{t('plans.title')}</h1>
      <p className="text-[15px] text-muted">{t('plans.intro')}</p>
      {notice && <p role="status" className="mt-4 flex items-center gap-2 rounded-2xl bg-brand-soft px-4 py-3 text-[14px] font-semibold text-brand"><Icon.CheckCircle size={20} filled />{notice}</p>}
      {error && <p role="alert" className="mt-4 rounded-2xl bg-danger/10 px-4 py-3 text-sm text-danger">{error}</p>}
      {watching?.status === 'PENDING' && watching.method !== 'manual' && <p role="status" className="mt-4 flex items-center gap-2 rounded-2xl bg-surface px-4 py-3 text-[14px]"><Icon.Spinner size={18} className="animate-spin" />{t('plans.confirming')}</p>}

      <h2 className="mt-8 font-display text-[22px] font-bold">{t('plans.forViewers')}</h2>
      <div className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Card title={t('plans.free')} tag={t('plans.freeTag')}>
          <p className="mt-2"><b className="font-display text-[26px] font-extrabold">{usd(0, locale)}</b></p>
          <Perks items={[t('plans.free1'), t('plans.free2'), t('plans.free3')]} />
        </Card>

        <Card title="Plus" tag={t('plans.plusTag')} highlight>
          {price(plans.plus, t('plans.perMonth'))}
          {status(!!me?.plans.plus.active, me?.plans.plus.via === 'plus' ? t('plans.activeUntil', { date: until(me.plans.plus.until) }) : t('plans.included'))}
          {plans.plus?.prices?.d1 && plans.plus.prices.d7 && <p className="mt-1 text-[13px] font-semibold text-brand">{t('plans.byDay', { day: amount(plans.plus.prices.d1, plans.plus), week: amount(plans.plus.prices.d7, plans.plus) })}</p>}
          <Perks items={[t('plans.plus1'), t('plans.plus2'), t('plans.offline'), t('plans.plus3')]} />
          <Choose onClick={() => choose('plus')} label={me?.plans.plus.via === 'plus' ? t('plans.addTime') : t('plans.getPlus')} />
        </Card>

        <Card title="Family & TV" tag={t('plans.familyTag')}>
          {plans.family && price(plans.family, t('plans.perMonth'))}
          {status(!!me?.plans.family.active, t('plans.activeUntil', { date: until(me?.plans.family.until ?? null) }))}
          <Perks items={[t('plans.family1', { seats: plans.family?.seats ?? 4 }), t('plans.family2'), t('plans.offline'), t('plans.family3')]} />
          <Choose onClick={() => choose('family')} label={me?.plans.family.active ? t('plans.addTime') : t('plans.getFamily')} />
        </Card>
      </div>

      <h2 className="mt-10 font-display text-[22px] font-bold">{t('plans.forCreators')}</h2>
      <div className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Card title={t('plans.starter')} tag={t('plans.starterTag')}>
          <p className="mt-2"><b className="font-display text-[26px] font-extrabold">{usd(0, locale)}</b></p>
          <Perks items={[t('plans.uploads', { count: plans.creatorPass?.freeVideos ?? 10 }), t('plans.earnFree'), t('plans.sizeEach', { gb: Math.round((plans.uploadMaxBytes ?? 20 * 1024 ** 3) / 1024 ** 3) }), t('plans.hdLater'), t('plans.hubStats')]} />
        </Card>

        <Card title={t('plans.pass')} tag={t('plans.passTag')}>
          {price(plans.creatorPass, t('plans.perYear'))}
          {status(!!me?.plans.creatorPass.active, t('plans.activeUntil', { date: until(me?.plans.creatorPass.until ?? null) }))}
          <Perks items={[t('plans.uploadsYear', { count: plans.creatorPass?.videosPerYear ?? 50 }), t('plans.sizeEach', { gb: Math.round((plans.uploadMaxBytes ?? 20 * 1024 ** 3) / 1024 ** 3) }), t('plans.hdLater'), t('plans.stayOnline')]} />
          <Link href="/hub/pass" className="mt-4 flex h-11 items-center justify-center rounded-2xl bg-brand text-[14px] font-bold text-on-brand hover:bg-brand-strong">{t('plans.getPass')}</Link>
        </Card>

        <Card title="Pro" tag={t('plans.proTag')} badge highlight>
          {price(plans.premium, t('plans.perMonth'))}
          {status(!!me?.premium.active, t('plans.active'))}
          <Perks items={[t('plans.pro1'), t('plans.pro2'), t('plans.pro3'), t('plans.pro4'), t('plans.pro5'), t('plans.pro6'), t('plans.offline')]} />
          <Link href="/premium" className="mt-4 flex h-11 items-center justify-center rounded-2xl bg-brand text-[14px] font-bold text-on-brand hover:bg-brand-strong">{t('plans.getPro')}</Link>
        </Card>
      </div>
      <p className="mt-6 text-[14px] text-muted">{t('plans.business')} <Link href="/studio/ads" className="font-semibold text-brand">Ad Studio</Link></p>

      {buying && choice && (
        <section aria-labelledby="checkout" className="mt-8 rounded-3xl border border-line bg-elevated p-5 sm:p-6">
          <div className="flex items-start gap-3">
            <h2 id="checkout" className="flex-1 font-display text-[20px] font-bold">{t('plans.howLong', { plan: choice === 'plus' ? 'Plus' : 'Family & TV' })}</h2>
            <button type="button" onClick={() => setChoice(null)} aria-label={t('plans.close')} className="rounded-full p-2 hover:bg-surface"><Icon.Close size={20} /></button>
          </div>
          <div role="radiogroup" aria-label={t('plans.length')} className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {lengths.map((k) => (
              <button key={k} type="button" role="radio" aria-checked={length === k} onClick={() => setLength(k)}
                className={`rounded-2xl border-2 px-3 py-2.5 text-left ${length === k ? 'border-brand bg-brand-soft' : 'border-line hover:border-faint'}`}>
                <span className="block text-[15px] font-bold">{lengthName(k)}</span>
                <span className="block text-[13px] text-muted">{local && buying.country ? money(charge(totalOf(k), local), local.currency, locale) : usd(totalOf(k), locale)}</span>
                {k === 'm12' && <span className="block text-[12px] font-semibold text-brand">{t('plans.twoFree')}</span>}
              </button>
            ))}
          </div>
          <div className="mt-4 max-w-lg">
            <PayPanel usdCents={totalOf(length)} plans={plans} label={choice === 'plus' ? t('plans.getPlus') : t('plans.getFamily')} onPaid={paid}
              start={async (method, phone) => (await api<{ payment: Payment }>(`/billing/plans/${choice}`, { body: { method, phone, ...(length.startsWith('d') ? { days: Number(length.slice(1)) } : { months: Number(length.slice(1)) }) } })).payment} />
          </div>
        </section>
      )}

      {family?.holder.active && (
        <section aria-labelledby="family" className="mt-8 rounded-3xl border border-line bg-elevated p-5 sm:p-6">
          <h2 id="family" className="font-display text-[20px] font-bold">{t('plans.yourFamily')}</h2>
          <p className="text-[14px] text-muted">{t('plans.familyHint', { count: family.holder.seats - 1 })}</p>
          <ul className="mt-3 divide-y divide-line">
            {family.holder.members.map((m) => (
              <li key={m.id} className="flex items-center gap-3 py-2.5">
                <span className="min-w-0 flex-1 truncate text-[15px]">{m.name ? `${m.name} · ` : ''}{m.email}</span>
                <button type="button" onClick={() => void familyCall(() => api<Family>(`/billing/family/members/${m.id}`, { method: 'DELETE', body: {} }))} className="text-[13px] font-semibold text-danger hover:underline">{t('plans.remove')}</button>
              </li>
            ))}
            {!family.holder.members.length && <li className="py-2.5 text-[14px] text-muted">{t('plans.nobody')}</li>}
          </ul>
          {family.holder.members.length < family.holder.seats - 1 && (
            <form className="mt-3 flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); void familyCall(() => api<Family>('/billing/family/members', { body: { email } })); }}>
              <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder={t('plans.theirEmail')} className="h-11 min-w-0 flex-1 rounded-xl border border-line bg-bg px-3 text-[15px] outline-none focus:border-brand" />
              <button type="submit" className="h-11 rounded-xl bg-brand px-5 text-[14px] font-semibold text-on-brand">{t('plans.add')}</button>
            </form>
          )}
        </section>
      )}

      {family?.memberOf && (
        <section className="mt-8 rounded-3xl border border-line bg-elevated p-5 sm:p-6">
          <p className="text-[15px]">{t('plans.memberOf1')} <b>{family.memberOf.email}</b>{family.memberOf.until ? ` · ${t('plans.activeUntil', { date: until(family.memberOf.until) })}` : ''}</p>
          <button type="button" onClick={() => void familyCall(() => api<Family>('/billing/family/membership', { method: 'DELETE', body: {} }))} className="mt-2 text-[13px] font-semibold text-danger hover:underline">{t('plans.leave')}</button>
        </section>
      )}
    </div>
  );
}

function Card({ title, tag, highlight, badge, children }: { title: string; tag: string; highlight?: boolean; badge?: boolean; children: React.ReactNode }) {
  return (
    <section className={`flex flex-col rounded-3xl border p-5 ${highlight ? 'border-brand bg-brand-soft/40' : 'border-line bg-elevated'}`}>
      <p className="text-[12px] font-semibold uppercase tracking-wide text-muted">{tag}</p>
      <h2 className="mt-1 flex items-center gap-2 font-display text-[22px] font-bold">{title}{badge && <VerifiedBadge size={20} kind="premium" />}</h2>
      {children}
    </section>
  );
}
function Perks({ items }: { items: string[] }) {
  return <ul className="mt-3 flex-1 space-y-1.5 text-[14px]">{items.map((t) => <li key={t} className="flex gap-2"><Icon.Check size={16} className="mt-0.5 shrink-0 text-brand" />{t}</li>)}</ul>;
}
function Choose({ onClick, label }: { onClick: () => void; label: string }) {
  return <button type="button" onClick={onClick} className="mt-4 h-11 rounded-2xl bg-brand text-[14px] font-bold text-on-brand hover:bg-brand-strong">{label}</button>;
}
function region(code: string, locale: string) {
  try { return new Intl.DisplayNames([locale], { type: 'region' }).of(code) ?? code; } catch { return code; }
}
