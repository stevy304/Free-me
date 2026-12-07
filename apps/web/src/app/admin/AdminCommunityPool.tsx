'use client';

import { useCallback, useEffect, useState } from 'react';
import { inputClass } from '@/components/Pickers';
import { api } from '@/lib/client-api';
import { usd } from '@/lib/money';
import { useShell } from '@/components/shell/ShellContext';

interface Rule { creatorPercent: number; watch: number; sparks: number; views: number; free: number; premium: number; perSpace: number }
interface Pool { month: string; source: string; grossCents: number; poolCents: number; allocatedCents: number; channels: number; note: string | null; at: string }
interface Split { month: string; source: string; grossCents: number; poolCents: number; saved: boolean; creators: Array<{ channelId: string; handle: string | null; name: string | null; watchHours: number; sparks: number; views: number; amountCents: number }> }

/** The last month that is over, as YYYY-MM. */
const lastMonth = () => { const d = new Date(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - 1); return d.toISOString().slice(0, 7); };

/**
 * Administration → Money → Community pool: the money of a month (AdSense, a sponsor) shared with monetised creators
 * by watch time, Sparks and views. Preview first, then share; each month and source is shared once.
 */
export function AdminCommunityPool() {
  const { locale } = useShell();
  const [rule, setRule] = useState<Rule | null>(null);
  const [pools, setPools] = useState<Pool[]>([]);
  const [form, setForm] = useState({ month: lastMonth(), usd: '', source: 'adsense', note: '' });
  const [split, setSplit] = useState<Split | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => api<{ rule: Rule; pools: Pool[] }>('/admin/billing/community-pool').then((r) => { setRule(r.rule); setPools(r.pools); }).catch((e: Error) => setError(e.message)), []);
  useEffect(() => { void load(); }, [load]);

  const cents = Math.round(Number(form.usd) * 100);
  const go = async (preview: boolean) => {
    setBusy(true); setError(null);
    try {
      const r = await api<Split>('/admin/billing/community-pool', { body: { month: form.month, usdCents: cents, source: form.source, note: form.note || undefined, preview } });
      setSplit(r);
      if (r.saved) await load();
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };

  return (
    <section className="rounded-2xl border border-line p-4">
      <h2 className="text-[18px] font-semibold">Community pool (AdSense and other income)</h2>
      {rule && <p className="text-[13px] text-muted">When Google (or a sponsor) pays you for a month, enter the amount: {rule.creatorPercent}% goes to monetised creators, split {rule.watch}% by watch time, {rule.sparks}% by Sparks and {rule.views}% by views of that month. Every account gets {rule.free} Sparks a month ({rule.premium} with Premium), at most {rule.perSpace} to one Space; Sparks from accounts under a week old or without watching do not count.</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        <input aria-label="Month" type="month" className={`${inputClass} w-44`} value={form.month} max={lastMonth()} onChange={(e) => { setForm({ ...form, month: e.target.value }); setSplit(null); }} />
        <input aria-label="Amount received (US dollars)" inputMode="decimal" placeholder="Amount, USD" className={`${inputClass} w-40`} value={form.usd} onChange={(e) => { setForm({ ...form, usd: e.target.value }); setSplit(null); }} />
        <select aria-label="Source" className={`${inputClass} w-36`} value={form.source} onChange={(e) => { setForm({ ...form, source: e.target.value }); setSplit(null); }}>
          <option value="adsense">AdSense</option><option value="sponsor">Sponsor</option><option value="other">Other</option>
        </select>
        <input aria-label="Note" placeholder="Note (optional)" className={`${inputClass} max-w-xs`} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
        <button type="button" disabled={busy || !(cents > 0)} onClick={() => void go(true)} className="h-10 rounded-xl border border-brand px-4 text-[14px] font-semibold text-brand disabled:opacity-50">Preview split</button>
        <button type="button" disabled={busy || !split || split.saved || !(cents > 0)} onClick={() => { if (window.confirm(`Pay ${usd(split?.poolCents ?? 0, locale)} to ${split?.creators.filter((c) => c.amountCents > 0).length ?? 0} creators for ${form.month}? This cannot be undone.`)) void go(false); }}
          className="h-10 rounded-xl bg-brand px-4 text-[14px] font-semibold text-on-brand disabled:opacity-50">Share with creators</button>
      </div>
      {error && <p role="alert" className="mt-2 text-[14px] text-danger">{error}</p>}
      {split && (
        <div className="mt-3 overflow-x-auto rounded-2xl border border-line">
          <p className="bg-surface px-4 py-2 text-[13px]">{split.saved ? 'Shared: ' : 'Preview: '}{usd(split.grossCents, locale)} received for {split.month}, {usd(split.poolCents, locale)} to {split.creators.filter((c) => c.amountCents > 0).length} creators.</p>
          <table className="w-full min-w-[560px] text-left text-[14px]">
            <thead className="text-[12px] uppercase tracking-wide text-muted"><tr><th className="px-4 py-2">Space</th><th className="px-4 py-2">Watch hours</th><th className="px-4 py-2">Sparks</th><th className="px-4 py-2">Views</th><th className="px-4 py-2">Amount</th></tr></thead>
            <tbody className="divide-y divide-line">{split.creators.map((c) => <tr key={c.channelId} className="tabular-nums"><td className="px-4 py-2">{c.name ?? c.channelId}{c.handle && <span className="text-muted"> @{c.handle}</span>}</td><td className="px-4 py-2">{c.watchHours}</td><td className="px-4 py-2">{c.sparks}</td><td className="px-4 py-2">{c.views}</td><td className="px-4 py-2 font-semibold">{usd(c.amountCents, locale)}</td></tr>)}</tbody>
          </table>
          {!split.creators.length && <p className="px-4 py-6 text-center text-[14px] text-muted">No monetised creator had watch time, Sparks or views that month: nothing would be paid.</p>}
        </div>
      )}
      {pools.length > 0 && (
        <ul className="mt-3 divide-y divide-line text-[14px]">
          {pools.map((p) => <li key={`${p.month}:${p.source}`} className="flex flex-wrap gap-3 py-2 tabular-nums"><span className="w-20">{p.month}</span><span className="w-20 capitalize">{p.source}</span><span>{usd(p.grossCents, locale)} received · {usd(p.allocatedCents, locale)} to {p.channels} creators</span>{p.note && <span className="text-muted">{p.note}</span>}</li>)}
        </ul>
      )}
    </section>
  );
}
