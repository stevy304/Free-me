'use client';

import { useState } from 'react';
import * as Icon from '@/components/icons';
import { api } from '@/lib/client-api';

export interface Costs {
  settings: { budgetUsd: number; fixedUsd: number; storageUsdPerGb: number; deliveryUsdPerGb: number };
  month: string; monthShare: number;
  watchHours: number; avgHeight: number | null; gbPerHour: number; deliveryGb: number; storageGb: number;
  usd: { fixed: number; storage: number; delivery: number; spent: number; projected: number; income: number };
  costPerHourUsd: number | null; deliveryPerHourUsd: number; headroomHours: number | null;
  level: 'ok' | 'near' | 'over';
}

const dollars = (v: number, d = 2) => v.toLocaleString('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: v && Math.abs(v) < 0.1 ? 4 : d, maximumFractionDigits: v && Math.abs(v) < 0.1 ? 4 : d });
const TONE = { ok: 'bg-emerald-500', near: 'bg-amber-500', over: 'bg-danger' } as const;
const LABEL = { ok: 'On budget', near: 'Near the limit', over: 'Over budget' } as const;

/**
 * Administration → Overview: what this month costs next to what it earns. Spend is estimated from the server and
 * storage prices set here and the watch time players report (at the quality they showed); a warning shows at 80%.
 */
export function CostMeter({ costs, onChange }: { costs: Costs; onChange: (c: Costs) => void }) {
  const [edit, setEdit] = useState(false);
  const [form, setForm] = useState(() => Object.fromEntries(Object.entries(costs.settings).map(([k, v]) => [k, String(v)])) as Record<keyof Costs['settings'], string>);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const c = costs; const b = c.settings.budgetUsd;
  const pct = (v: number) => `${Math.min(100, (v / b) * 100)}%`;
  const margin = c.usd.income - c.usd.spent;

  const save = async () => {
    setBusy(true); setError('');
    try {
      onChange(await api<Costs>('/admin/costs', { method: 'PUT', body: Object.fromEntries(Object.entries(form).map(([k, v]) => [k, Number(v)])) }));
      setEdit(false);
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };
  const field = (k: keyof Costs['settings'], label: string, step: string) => (
    <label className="block text-[12px] text-muted">{label}
      <span className="mt-1 flex h-10 items-center gap-1 rounded-xl border border-line bg-elevated px-3 text-[14px] text-ink">$<input inputMode="decimal" step={step} value={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.value.replace(/[^\d.]/g, '') })} className="w-full bg-transparent tabular-nums outline-none" /></span>
    </label>
  );

  return (
    <section aria-labelledby="cost-title" data-testid="cost-meter" className="rounded-2xl border border-line bg-elevated p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="cost-title" className="flex items-center gap-2 text-[16px] font-semibold"><Icon.Wallet size={18} />Costs this month</h2>
        <div className="flex items-center gap-2">
          <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[12px] font-semibold ${c.level === 'ok' ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400' : c.level === 'near' ? 'bg-amber-500/15 text-amber-700 dark:text-amber-400' : 'bg-danger/10 text-danger'}`}><span className={`h-2 w-2 rounded-full ${TONE[c.level]}`} />{LABEL[c.level]}</span>
          <button type="button" onClick={() => setEdit(!edit)} aria-expanded={edit} className="h-8 rounded-xl bg-surface px-3 text-[13px] font-semibold hover:bg-surface-hover">{edit ? 'Close' : 'Prices'}</button>
        </div>
      </div>

      {c.level !== 'ok' && <p role="alert" className={`mt-3 flex gap-2 rounded-xl p-3 text-[13px] ${c.level === 'over' ? 'bg-danger/10 text-danger' : 'bg-amber-500/10 text-amber-800 dark:text-amber-300'}`}>
        <Icon.Warning size={16} className="mt-0.5 shrink-0" />
        {c.level === 'over' ? `Heading for ${dollars(c.usd.projected)}, over the ${dollars(b, 0)} budget.` : `Heading for ${dollars(c.usd.projected)} of ${dollars(b, 0)}.`} Keep 1080p for partners, check storage, or raise the budget.
      </p>}

      <div className="mt-4 flex flex-wrap items-end justify-between gap-x-6 gap-y-1">
        <p><span className="font-display text-[30px] font-extrabold tabular-nums">{dollars(c.usd.projected)}</span> <span className="text-[14px] text-muted">expected of {dollars(b, 0)}</span></p>
        <p className="text-[13px] text-muted tabular-nums">{dollars(c.usd.spent)} so far · {Math.round(c.monthShare * 100)}% of the month</p>
      </div>
      <div className="relative mt-2 h-3 overflow-hidden rounded-full bg-surface" role="meter" aria-valuemin={0} aria-valuemax={b} aria-valuenow={c.usd.projected} aria-label="Expected spend against the budget">
        <div className={`absolute inset-y-0 left-0 opacity-35 ${TONE[c.level]}`} style={{ width: pct(c.usd.projected) }} />
        <div className={`absolute inset-y-0 left-0 ${TONE[c.level]}`} style={{ width: pct(c.usd.spent) }} />
        <div className="absolute inset-y-0 w-0.5 bg-ink/40" style={{ left: '80%' }} aria-hidden="true" />
      </div>

      <dl className="mt-4 grid grid-cols-2 gap-2 text-[13px] sm:grid-cols-4">
        <Stat k="Income this month" v={dollars(c.usd.income)} note={margin >= 0 ? `${dollars(margin)} above spend` : `${dollars(-margin)} below spend`} good={margin >= 0} />
        <Stat k="Per hour watched" v={c.costPerHourUsd === null ? '—' : dollars(c.costPerHourUsd)} note={`delivery ${dollars(c.deliveryPerHourUsd)}`} />
        <Stat k="Watched" v={`${c.watchHours.toLocaleString('en-US')} h`} note={`${c.deliveryGb.toLocaleString('en-US')} GB sent${c.avgHeight ? ` · ~${c.avgHeight}p` : ''}`} />
        <Stat k="Stored" v={`${c.storageGb.toLocaleString('en-US')} GB`} note={`${dollars(c.usd.storage)} a month`} />
      </dl>
      <p className="mt-2 text-[12px] text-muted">Server {dollars(c.usd.fixed, 0)} · storage {dollars(c.usd.storage)} · delivery {dollars(c.usd.delivery)} so far{c.headroomHours !== null && c.level !== 'over' ? ` · room for about ${c.headroomHours.toLocaleString('en-US')} more hours` : ''}. Estimates.</p>

      {edit && <div className="mt-4 rounded-2xl bg-surface p-4">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {field('budgetUsd', 'Monthly budget', '1')}
          {field('fixedUsd', 'Server & fixed / month', '1')}
          {field('storageUsdPerGb', 'Storage / GB-month', '0.001')}
          {field('deliveryUsdPerGb', 'Delivery / GB', '0.001')}
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <button type="button" disabled={busy || !(Number(form.budgetUsd) >= 1)} onClick={() => void save()} className="flex h-10 items-center gap-2 rounded-xl bg-brand px-5 text-[14px] font-semibold text-on-brand hover:bg-brand-strong disabled:opacity-50">{busy && <Icon.Spinner size={16} className="animate-spin" />}Save</button>
          <p className="text-[12px] text-muted">Cloudflare R2: storage about $0.015, egress free.</p>
          {error && <p role="alert" className="text-[13px] text-danger">{error}</p>}
        </div>
      </div>}
    </section>
  );
}

function Stat({ k, v, note, good }: { k: string; v: string; note: string; good?: boolean }) {
  return <div className="rounded-xl bg-surface p-3"><dt className="text-muted">{k}</dt><dd className="mt-0.5 text-[18px] font-bold tabular-nums">{v}</dd><dd className={`text-[12px] ${good === undefined ? 'text-muted' : good ? 'text-emerald-700 dark:text-emerald-400' : 'text-danger'}`}>{note}</dd></div>;
}
