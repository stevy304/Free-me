'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import * as Icon from '@/components/icons';
import { api } from '@/lib/client-api';
import { compactNumber } from '@/lib/format';
import { useShell } from '@/components/shell/ShellContext';
import { Sparkline, AreaChart, Delta } from '@/components/charts/Mini';

interface Stats {
  series: Array<{ day: string; views: number; watchSeconds: number; newFollowers: number }>;
  totals: { views: number; watchSeconds: number; newFollowers: number; followers: number; previous: { views: number; watchSeconds: number; newFollowers: number } };
  topVideos: Array<{ id: string; title: string; thumbnailUrl: string | null; views: number; watchSeconds: number }>;
}
interface Sparks {
  thisMonth: number; lastMonth: number; allTime: number; supporters: number; resetsAt: string;
  series: Array<{ day: string; sparks: number }>;
  topVideos: Array<{ id: string; title: string; thumbnailUrl: string | null; sparks: number }>;
  lastPool: { month: string | null; amountCents: number; description: string } | null;
}
interface Money { balance: { availableCents: number; lifetimeCents: number } }

const usd = (cents: number, locale: string) => (cents / 100).toLocaleString(locale, { style: 'currency', currency: 'USD' });
const hours = (s: number) => Math.round((s / 3600) * 10) / 10;

/** Creator Hub → Dashboard: the Space at a glance. Sparks this month first, then 28 days of views, watch time and followers, money, and the videos people love most. */
export function HubDashboard({ handle, onTab }: { handle: string; onTab: (tab: 'videos' | 'stats' | 'money') => void }) {
  const { locale, t } = useShell();
  const [stats, setStats] = useState<Stats | null>(null);
  const [sparks, setSparks] = useState<Sparks | null>(null);
  const [money, setMoney] = useState<Money | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api<Stats>('/hub/stats?days=28').then(setStats).catch((e) => setError((e as Error).message));
    api<Sparks>('/hub/sparks').then(setSparks).catch((e) => setError((e as Error).message));
    api<Money>('/hub/monetisation').then(setMoney).catch(() => undefined);
  }, []);
  if (error) return <p role="alert" className="py-10 text-center text-[14px] text-danger">{error}</p>;

  const tot = stats?.totals;
  const daysLeft = sparks ? Math.max(0, Math.ceil((new Date(sparks.resetsAt).getTime() - Date.now()) / 86_400_000)) : 0;
  const tiles = [
    { label: t('stats.views'), value: tot ? compactNumber(tot.views, locale) : null, now: tot?.views ?? 0, before: tot?.previous.views ?? 0, line: stats?.series.map((d) => d.views) ?? [], icon: Icon.Eye },
    { label: t('stats.watchTime'), value: tot ? `${hours(tot.watchSeconds).toLocaleString(locale)} h` : null, now: tot?.watchSeconds ?? 0, before: tot?.previous.watchSeconds ?? 0, line: stats?.series.map((d) => d.watchSeconds) ?? [], icon: Icon.Clock },
    { label: t('stats.newFollowers'), value: tot ? `+${compactNumber(tot.newFollowers, locale)}` : null, now: tot?.newFollowers ?? 0, before: tot?.previous.newFollowers ?? 0, line: stats?.series.map((d) => d.newFollowers) ?? [], icon: Icon.PersonAdd },
  ];

  return (
    <div className="space-y-5 py-6" data-testid="hub-dashboard">
      {/* Sparks hero */}
      <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-brand via-brand-strong to-accent p-6 text-on-brand shadow-lg sm:p-8">
        <div aria-hidden className="pointer-events-none absolute -right-16 -top-16 h-64 w-64 rounded-full bg-white/10 blur-2xl" />
        <div aria-hidden className="pointer-events-none absolute -bottom-24 left-1/3 h-56 w-56 rounded-full bg-white/10 blur-3xl" />
        <div className="relative grid gap-6 lg:grid-cols-[1.1fr_1fr] lg:items-end">
          <div>
            <p className="flex items-center gap-2 text-[13px] font-semibold uppercase tracking-[0.14em] text-on-brand/80"><Icon.Spark size={16} filled />{t('dash.sparksThisMonth')}</p>
            <p className="mt-2 font-display text-[56px] font-extrabold leading-none tabular-nums sm:text-[72px]" data-testid="dash-sparks">{sparks ? compactNumber(sparks.thisMonth, locale) : '—'}</p>
            <div className="mt-3 flex flex-wrap items-center gap-2 text-[13px]">
              {sparks && <span className="rounded-full bg-white/15 px-3 py-1 font-semibold backdrop-blur">{t(sparks.supporters === 1 ? 'dash.supporters.one' : 'dash.supporters.other', { count: compactNumber(sparks.supporters, locale) })}</span>}
              {sparks && <span className="rounded-full bg-white/15 px-3 py-1 backdrop-blur">{t('dash.lastMonth', { count: compactNumber(sparks.lastMonth, locale) })}</span>}
              {sparks && <span className="rounded-full bg-white/15 px-3 py-1 backdrop-blur">{t('dash.allTime', { count: compactNumber(sparks.allTime, locale) })}</span>}
            </div>
            <p className="mt-4 max-w-md text-[13px] leading-relaxed text-on-brand/85">{t('dash.sparksHelp', { days: daysLeft })}</p>
          </div>
          <div className="rounded-2xl bg-black/10 p-3 backdrop-blur-sm">
            {sparks ? <AreaChart values={sparks.series.map((d) => d.sparks)} labels={sparks.series.map((d) => d.day)} locale={locale} height={140} tone="light" label={t('dash.sparksPerDay')} /> : <div className="h-[140px] animate-pulse rounded-xl bg-white/10" />}
          </div>
        </div>
      </section>

      {/* Key numbers, 28 days */}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {tiles.map(({ label, value, now, before, line, icon: I }) => (
          <button key={label} type="button" onClick={() => onTab('stats')} className="group rounded-2xl border border-line bg-elevated p-4 text-left transition hover:-translate-y-0.5 hover:shadow-md">
            <div className="flex items-center justify-between"><p className="text-[13px] font-medium text-muted">{label}</p><span className="grid h-8 w-8 place-items-center rounded-xl bg-surface text-muted group-hover:text-brand"><I size={17} /></span></div>
            {value === null ? <div className="mt-2 h-9 w-24 animate-pulse rounded-lg bg-surface" /> : <p className="mt-1 font-display text-[30px] font-extrabold tabular-nums" suppressHydrationWarning>{value}</p>}
            <div className="mt-1 flex items-end justify-between gap-3"><Delta now={now} before={before} label={t('dash.vsPrevious')} /><Sparkline values={line} className="h-8 w-24 text-brand" /></div>
          </button>
        ))}
        <button type="button" onClick={() => onTab('money')} className="group rounded-2xl border border-line bg-elevated p-4 text-left transition hover:-translate-y-0.5 hover:shadow-md">
          <div className="flex items-center justify-between"><p className="text-[13px] font-medium text-muted">{t('money.available')}</p><span className="grid h-8 w-8 place-items-center rounded-xl bg-surface text-muted group-hover:text-brand"><Icon.Wallet size={17} /></span></div>
          <p className="mt-1 font-display text-[30px] font-extrabold tabular-nums">{money ? usd(money.balance.availableCents, locale) : '—'}</p>
          <p className="mt-1 text-[12px] text-muted">{money ? t('dash.lifetime', { amount: usd(money.balance.lifetimeCents, locale) }) : t('dash.joinToEarn')}</p>
        </button>
      </div>

      <div className="grid gap-5 lg:grid-cols-[1.4fr_1fr]">
        <section className="rounded-2xl border border-line bg-elevated p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2"><h2 className="text-[16px] font-bold">{t('stats.viewsPerDay')}</h2><button type="button" onClick={() => onTab('stats')} className="text-[13px] font-semibold text-brand">{t('dash.seeStats')}</button></div>
          {stats ? <div className="mt-3"><AreaChart values={stats.series.map((d) => d.views)} labels={stats.series.map((d) => d.day)} locale={locale} height={200} label={t('stats.viewsPerDay')} /></div> : <div className="mt-3 h-[200px] animate-pulse rounded-xl bg-surface" />}
        </section>
        <section className="rounded-2xl border border-line bg-elevated p-4 sm:p-5">
          <h2 className="flex items-center gap-2 text-[16px] font-bold"><Icon.Spark size={18} className="text-brand" filled />{t('dash.mostSparked')}</h2>
          {!sparks ? <div className="mt-3 h-40 animate-pulse rounded-xl bg-surface" /> : sparks.topVideos.length ? (
            <ol className="mt-3 space-y-2">
              {sparks.topVideos.map((v, i) => {
                const max = sparks.topVideos[0].sparks || 1;
                return (
                  <li key={v.id}><Link href={`/watch/${v.id}`} className="flex items-center gap-3 rounded-xl p-1.5 hover:bg-surface">
                    <span className="w-4 text-center text-[13px] font-bold text-muted">{i + 1}</span>
                    {v.thumbnailUrl ? <img src={v.thumbnailUrl} alt="" className="aspect-video w-20 shrink-0 rounded-lg object-cover" /> : <span className="aspect-video w-20 shrink-0 rounded-lg bg-surface" />}
                    <span className="min-w-0 flex-1"><span className="line-clamp-1 text-[14px] font-medium">{v.title}</span>
                      <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-surface"><span className="block h-full rounded-full bg-gradient-to-r from-brand to-accent" style={{ width: `${Math.max(6, (v.sparks / max) * 100)}%` }} /></span></span>
                    <span className="flex shrink-0 items-center gap-1 text-[13px] font-semibold tabular-nums"><Icon.Spark size={14} className="text-brand" filled />{compactNumber(v.sparks, locale)}</span>
                  </Link></li>
                );
              })}
            </ol>
          ) : <p className="mt-6 text-center text-[14px] text-muted">{t('dash.noSparksYet')}</p>}
        </section>
      </div>

      <div className="grid gap-5 lg:grid-cols-[1.4fr_1fr]">
        <section className="rounded-2xl border border-line bg-elevated p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2"><h2 className="text-[16px] font-bold">{t('dash.topVideos')}</h2><button type="button" onClick={() => onTab('videos')} className="text-[13px] font-semibold text-brand">{t('dash.allVideos')}</button></div>
          {!stats ? <div className="mt-3 h-40 animate-pulse rounded-xl bg-surface" /> : stats.topVideos.length ? (
            <div className="mt-3 overflow-x-auto"><table className="w-full min-w-[420px] text-left text-[14px]">
              <thead className="text-[12px] text-muted"><tr><th className="pb-2 font-medium">{t('dash.video')}</th><th className="pb-2 text-right font-medium">{t('stats.views')}</th><th className="pb-2 text-right font-medium">{t('stats.watchTimeH')}</th></tr></thead>
              <tbody className="divide-y divide-line">{stats.topVideos.slice(0, 5).map((v) => (
                <tr key={v.id}><td className="py-2 pr-3"><Link href={`/watch/${v.id}`} className="flex items-center gap-3 hover:text-brand">{v.thumbnailUrl ? <img src={v.thumbnailUrl} alt="" className="aspect-video w-16 shrink-0 rounded-md object-cover" /> : <span className="aspect-video w-16 shrink-0 rounded-md bg-surface" />}<span className="line-clamp-1">{v.title}</span></Link></td>
                  <td className="py-2 text-right tabular-nums">{compactNumber(v.views, locale)}</td><td className="py-2 text-right tabular-nums">{hours(v.watchSeconds)}</td></tr>
              ))}</tbody></table></div>
          ) : <p className="mt-6 text-center text-[14px] text-muted">{t('dash.noViewsYet')}</p>}
        </section>
        <section className="flex flex-col rounded-2xl border border-line bg-elevated p-4 sm:p-5">
          <h2 className="flex items-center gap-2 text-[16px] font-bold"><Icon.Wallet size={18} className="text-brand" />{t('dash.howPaid')}</h2>
          <p className="mt-2 text-[13px] leading-relaxed text-muted">{t('dash.howPaidText')}</p>
          <div className="mt-3 grid grid-cols-3 gap-2 text-center">
            {[['60%', t('stats.watchTime')], ['25%', 'Sparks'], ['15%', t('stats.views')]].map(([p, l]) => <div key={l} className="rounded-xl bg-surface px-2 py-3"><p className="font-display text-[20px] font-extrabold">{p}</p><p className="text-[11px] text-muted">{l}</p></div>)}
          </div>
          {sparks?.lastPool && <p className="mt-3 rounded-xl bg-brand-soft px-3 py-2 text-[13px] text-brand">{t('dash.lastPool', { amount: usd(sparks.lastPool.amountCents, locale), month: sparks.lastPool.month ?? '' })}</p>}
          <Link href={`/@${handle}`} className="mt-auto pt-4 text-[13px] font-semibold text-brand">{t('dash.viewSpace')}</Link>
        </section>
      </div>
    </div>
  );
}
