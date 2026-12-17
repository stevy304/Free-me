'use client';

import { useCallback, useEffect, useState } from 'react';
import * as Icon from '@/components/icons';
import { api } from '@/lib/client-api';
import { compactNumber, timeAgo } from '@/lib/format';
import { useShell } from '@/components/shell/ShellContext';
import { AreaChart, Delta, Sparkline } from '@/components/charts/Mini';
import { CostMeter, type Costs } from './CostMeter';

interface Overview {
  at: string;
  people: { users: number; new24h: number; new7d: number; newPrev7d: number; active24h: number; active7d: number; active30d: number; premium: number };
  creators: { spaces: number; monetised: number };
  content: { ready: number; uploads24h: number; uploads7d: number; uploadsPrev7d: number };
  watching: { views7d: number; viewsPrev7d: number; watchSeconds7d: number; watchSecondsPrev7d: number };
  sparks: { thisMonth: number; givers: number };
  money: { income30dCents: number; owedToCreatorsCents: number; payoutsWaiting: number; payoutsWaitingCents: number };
  costs: Costs;
  attention: { reports: number; applications: number; businesses: number; campaigns: number; failedVideos24h: number; stuckVideos: number; payouts: number };
  series: Array<{ day: string; signups: number; uploads: number; views: number; watchSeconds: number; sparks: number }>;
  topSpaces: Array<{ id: string; handle: string; name: string; followers: number; views: number; watchSeconds: number; sparks: number }>;
}
interface System {
  ok: boolean; warnings: string[];
  app: { environment: string; uptimeSeconds: number; node: string; memoryMb: number };
  services: Record<string, string | boolean>;
  processing: { queue: Record<string, number> | null; stuckOver2h: number; failedLast24h: number };
  storage: { sourceBytes: string; mediaBytes: string };
}
export type AdminTab = 'overview' | 'recs' | 'users' | 'creators' | 'money' | 'signin' | 'launch' | 'secrets' | 'rights' | 'android' | 'health' | 'audit' | 'words' | 'adnets';

const usd = (c: number) => (c / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' });
const hours = (s: number) => Math.round(s / 3600);
const gb = (b: string) => `${(Number(b) / 1024 ** 3).toFixed(1)} GB`;
const uptime = (s: number) => (s > 86_400 ? `${Math.floor(s / 86_400)}d ${Math.floor((s % 86_400) / 3600)}h` : `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`);
type Series = keyof Omit<Overview['series'][number], 'day'>;
const CHARTS: Array<[Series, string]> = [['views', 'Views'], ['watchSeconds', 'Watch hours'], ['signups', 'New accounts'], ['uploads', 'Uploads'], ['sparks', 'Sparks given']];

/** Administration → Overview: the whole platform on one screen, refreshed every minute. */
export function AdminOverview({ go }: { go: (tab: AdminTab) => void }) {
  const { locale } = useShell();
  const [data, setData] = useState<Overview | null>(null);
  const [sys, setSys] = useState<System | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [chart, setChart] = useState<Series>('views');
  const load = useCallback(() => {
    api<Overview>('/admin/overview').then((d) => { setData(d); setError(null); }).catch((e) => setError((e as Error).message));
    api<System>('/admin/system').then(setSys).catch(() => undefined);
  }, []);
  useEffect(() => { load(); const i = setInterval(load, 60_000); return () => clearInterval(i); }, [load]);

  if (error && !data) return <p role="alert" className="mt-6 rounded-xl bg-danger/10 px-4 py-3 text-[14px] text-danger">{error}</p>;
  const d = data;
  const line = (k: Series) => d?.series.map((r) => (k === 'watchSeconds' ? hours(r.watchSeconds) : r[k])) ?? [];
  const kpis = d ? [
    { label: 'Accounts', value: compactNumber(d.people.users, locale), sub: `+${d.people.new7d} this week`, now: d.people.new7d, before: d.people.newPrev7d, line: line('signups'), icon: Icon.Person },
    { label: 'Active (7 days)', value: compactNumber(d.people.active7d, locale), sub: `${compactNumber(d.people.active24h, locale)} today · ${compactNumber(d.people.active30d, locale)} in 30 days`, icon: Icon.Monitor },
    { label: 'Views (7 days)', value: compactNumber(d.watching.views7d, locale), now: d.watching.views7d, before: d.watching.viewsPrev7d, line: line('views'), icon: Icon.Eye },
    { label: 'Watch hours (7 days)', value: compactNumber(hours(d.watching.watchSeconds7d), locale), now: d.watching.watchSeconds7d, before: d.watching.watchSecondsPrev7d, line: line('watchSeconds'), icon: Icon.Clock },
    { label: 'Uploads (7 days)', value: compactNumber(d.content.uploads7d, locale), now: d.content.uploads7d, before: d.content.uploadsPrev7d, line: line('uploads'), icon: Icon.Upload },
    { label: 'Sparks this month', value: compactNumber(d.sparks.thisMonth, locale), sub: `from ${compactNumber(d.sparks.givers, locale)} people`, line: line('sparks'), icon: Icon.Spark },
    { label: 'Income (30 days)', value: usd(d.money.income30dCents), sub: `${compactNumber(d.people.premium, locale)} Premium members`, icon: Icon.Wallet, tab: 'money' as AdminTab },
    { label: 'Owed to creators', value: usd(d.money.owedToCreatorsCents), sub: `${d.creators.monetised} monetised of ${d.creators.spaces} Spaces`, icon: Icon.Hub, tab: 'creators' as AdminTab },
  ] : [];
  const todo: Array<[string, number, AdminTab | string, boolean?]> = d ? [
    ['Reports to review', d.attention.reports, '/moderation'],
    ['Creator applications', d.attention.applications, 'creators'],
    ['Payouts waiting', d.attention.payouts, 'money'],
    ['Ad campaigns to review', d.attention.campaigns, 'money'],
    ['Business verifications', d.attention.businesses, 'money'],
    ['Videos failed (24 h)', d.attention.failedVideos24h, 'health', true],
    ['Videos stuck processing', d.attention.stuckVideos, 'health', true],
  ] : [];
  const waiting = todo.reduce((a, [, n]) => a + n, 0);

  return (
    <div className="space-y-5 py-6" data-testid="admin-overview">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className={`relative flex h-3 w-3`}><span className={`absolute inline-flex h-full w-full animate-ping rounded-full opacity-60 ${sys?.ok === false ? 'bg-danger' : 'bg-emerald-500'}`} /><span className={`relative inline-flex h-3 w-3 rounded-full ${sys?.ok === false ? 'bg-danger' : 'bg-emerald-500'}`} /></span>
          <p className="text-[14px] font-medium">{!sys ? 'Checking systems…' : sys.ok ? 'All systems normal' : `${sys.warnings.length} warning${sys.warnings.length === 1 ? '' : 's'}`}</p>
          {d && <span className="text-[13px] text-muted">Updated {timeAgo(d.at, locale)}</span>}
        </div>
        <button type="button" onClick={load} className="flex h-9 items-center gap-2 rounded-xl bg-surface px-3 text-[13px] font-semibold hover:bg-surface-hover"><Icon.Trail size={16} />Refresh</button>
      </div>
      {sys && !sys.ok && <ul className="space-y-1 rounded-2xl border border-danger/30 bg-danger/5 p-4 text-[14px] text-danger">{sys.warnings.map((w) => <li key={w} className="flex gap-2"><Icon.Warning size={16} className="mt-0.5 shrink-0" />{w}</li>)}</ul>}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {d ? kpis.map((k) => (
          <button key={k.label} type="button" disabled={!k.tab} onClick={() => k.tab && go(k.tab)} className="group rounded-2xl border border-line bg-elevated p-4 text-left transition enabled:hover:-translate-y-0.5 enabled:hover:shadow-md disabled:cursor-default">
            <div className="flex items-center justify-between"><p className="text-[13px] font-medium text-muted">{k.label}</p><span className="grid h-8 w-8 place-items-center rounded-xl bg-surface text-muted"><k.icon size={17} /></span></div>
            <p className="mt-1 font-display text-[28px] font-extrabold tabular-nums">{k.value}</p>
            <div className="mt-1 flex min-h-8 items-end justify-between gap-3">
              {k.now !== undefined ? <Delta now={k.now} before={k.before ?? 0} label="vs last week" /> : <span className="text-[12px] text-muted">{k.sub}</span>}
              {k.line && <Sparkline values={k.line} className="h-8 w-20 shrink-0 text-brand" />}
            </div>
          </button>
        )) : Array.from({ length: 8 }, (_, i) => <div key={i} className="h-[124px] animate-pulse rounded-2xl bg-surface" />)}
      </div>

      {d?.costs && <CostMeter costs={d.costs} onChange={(costs) => setData({ ...d, costs })} />}

      <div className="grid gap-5 xl:grid-cols-[1.6fr_1fr]">
        <section className="rounded-2xl border border-line bg-elevated p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-[16px] font-bold">Last 30 days</h2>
            <div role="radiogroup" aria-label="Chart" className="flex flex-wrap gap-1">
              {CHARTS.map(([k, l]) => <button key={k} type="button" role="radio" aria-checked={chart === k} onClick={() => setChart(k)} className={`rounded-full px-3 py-1 text-[12px] font-semibold ${chart === k ? 'bg-ink text-bg' : 'bg-surface text-muted hover:text-ink'}`}>{l}</button>)}
            </div>
          </div>
          {d ? <div className="mt-3"><AreaChart values={line(chart)} labels={d.series.map((r) => r.day)} locale={locale} height={240} label={CHARTS.find(([k]) => k === chart)![1]} /></div> : <div className="mt-3 h-[240px] animate-pulse rounded-xl bg-surface" />}
        </section>
        <section className="rounded-2xl border border-line bg-elevated p-4 sm:p-5">
          <h2 className="flex items-center justify-between text-[16px] font-bold">Needs attention {d && <span className={`rounded-full px-2.5 py-0.5 text-[12px] ${waiting ? 'bg-brand text-on-brand' : 'bg-surface text-muted'}`}>{waiting}</span>}</h2>
          <ul className="mt-3 divide-y divide-line">
            {todo.map(([label, n, to, bad]) => (
              <li key={label}>
                {to.startsWith('/') ? <a href={to} className="flex items-center justify-between py-2.5 text-[14px] hover:text-brand">{label}<Count n={n} bad={bad} /></a>
                  : <button type="button" onClick={() => go(to as AdminTab)} className="flex w-full items-center justify-between py-2.5 text-left text-[14px] hover:text-brand">{label}<Count n={n} bad={bad} /></button>}
              </li>
            ))}
            {!d && <li className="h-48 animate-pulse rounded-xl bg-surface" />}
          </ul>
        </section>
      </div>

      <div className="grid gap-5 xl:grid-cols-[1.6fr_1fr]">
        <section className="rounded-2xl border border-line bg-elevated p-4 sm:p-5">
          <h2 className="text-[16px] font-bold">Top Spaces this month</h2>
          {d && d.topSpaces.length ? (
            <div className="mt-3 overflow-x-auto"><table className="w-full min-w-[520px] text-left text-[14px]">
              <thead className="text-[12px] text-muted"><tr><th className="pb-2 font-medium">Space</th><th className="pb-2 text-right font-medium">Followers</th><th className="pb-2 text-right font-medium">Views</th><th className="pb-2 text-right font-medium">Watch h</th><th className="pb-2 text-right font-medium">Sparks</th></tr></thead>
              <tbody className="divide-y divide-line">{d.topSpaces.map((s, i) => (
                <tr key={s.id}><td className="py-2 pr-3"><a href={`/@${s.handle}`} className="flex items-center gap-3 hover:text-brand"><span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-gradient-to-br from-brand to-accent text-[12px] font-bold text-on-brand">{i + 1}</span><span className="min-w-0"><span className="block truncate font-medium">{s.name}</span><span className="block text-[12px] text-muted">@{s.handle}</span></span></a></td>
                  <td className="py-2 text-right tabular-nums">{compactNumber(s.followers, locale)}</td><td className="py-2 text-right tabular-nums">{compactNumber(s.views, locale)}</td><td className="py-2 text-right tabular-nums">{compactNumber(hours(s.watchSeconds), locale)}</td><td className="py-2 text-right font-semibold tabular-nums text-brand">{compactNumber(s.sparks, locale)}</td></tr>
              ))}</tbody></table></div>
          ) : <p className="mt-6 text-center text-[14px] text-muted">{d ? 'No views or Sparks yet this month.' : 'Loading…'}</p>}
        </section>
        <section className="rounded-2xl border border-line bg-elevated p-4 sm:p-5">
          <div className="flex items-center justify-between"><h2 className="text-[16px] font-bold">System</h2><button type="button" onClick={() => go('health')} className="text-[13px] font-semibold text-brand">Playback health</button></div>
          {sys ? (
            <dl className="mt-3 grid grid-cols-2 gap-2 text-[13px]">
              {Object.entries(sys.services).map(([k, v]) => <Svc key={k} name={k} value={v} />)}
              <Stat k="Queue waiting" v={String((sys.processing.queue?.waiting ?? 0) + (sys.processing.queue?.prioritized ?? 0))} />
              <Stat k="Processing now" v={String(sys.processing.queue?.active ?? 0)} />
              <Stat k="Media stored" v={gb(sys.storage.mediaBytes)} />
              <Stat k="Originals stored" v={gb(sys.storage.sourceBytes)} />
              <Stat k="API uptime" v={uptime(sys.app.uptimeSeconds)} />
              <Stat k="API memory" v={`${sys.app.memoryMb} MB`} />
            </dl>
          ) : <div className="mt-3 h-48 animate-pulse rounded-xl bg-surface" />}
        </section>
      </div>
    </div>
  );
}

function Count({ n, bad }: { n: number; bad?: boolean }) {
  return <span className={`min-w-7 rounded-full px-2 py-0.5 text-center text-[12px] font-semibold tabular-nums ${!n ? 'bg-surface text-faint' : bad ? 'bg-danger/10 text-danger' : 'bg-brand-soft text-brand'}`}>{n}</span>;
}
const NAMES: Record<string, string> = { database: 'Database', redis: 'Redis', storage: 'Storage', email: 'Email', googleSignIn: 'Google sign-in', autoCaptions: 'Auto captions' };
function Svc({ name, value }: { name: string; value: string | boolean }) {
  const good = value === true || value === 'ok' || (typeof value === 'string' && !['down', 'not configured', 'console'].includes(value));
  return <div className="flex items-center justify-between rounded-xl bg-surface px-3 py-2"><dt className="text-muted">{NAMES[name] ?? name}</dt><dd className="flex items-center gap-1.5 font-medium"><span className={`h-2 w-2 rounded-full ${good ? 'bg-emerald-500' : 'bg-amber-500'}`} />{typeof value === 'boolean' ? (value ? 'On' : 'Off') : value}</dd></div>;
}
function Stat({ k, v }: { k: string; v: string }) {
  return <div className="flex items-center justify-between rounded-xl bg-surface px-3 py-2"><dt className="text-muted">{k}</dt><dd className="font-semibold tabular-nums">{v}</dd></div>;
}
