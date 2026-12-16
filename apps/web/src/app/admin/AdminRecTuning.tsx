'use client';

import { useCallback, useEffect, useState } from 'react';
import * as Icon from '@/components/icons';
import { api } from '@/lib/client-api';
import { timeAgo } from '@/lib/format';
import { useShell } from '@/components/shell/ShellContext';

type Weights = Record<string, number>;
interface Arm { shown: number; watchedHalf: number; opened: number }
interface Result { live: Arm; test: Arm; verdict: string; why: string; lift: number; z: number; days: number }
interface Set { id: string; status: string; weights: Weights; trainedOn: number; note: string | null; result: Result | null; createdAt: string; startedAt: string | null; decidedAt: string | null }
interface Tuning {
  settings: { enabled: boolean; samplePercent: number; minSamples: number; testDays: number };
  hand: Weights;
  samples: { total: number; labelled: number; last7Days: number; watchedHalf: number; needed: number };
  live: Set | null; testing: Set | null; history: Set[];
}
const NAMES: Record<string, string> = {
  related: 'Related to what you watched', following: 'Followed Space', channel: 'Your affinity to the Space', topic: 'Your topics', picked: 'Topics you picked', tags: 'Shared tags',
  quality: 'Quality (watched to the end)', momentum: 'Momentum', fresh: 'Freshness', language: 'Your language', country: 'Your country', proven: 'Passed first-chance test',
  avoidChannel: '"Not for me" Space (−)', avoidTopic: '"Not for me" topic (−)', finished: 'Already finished (−)', started: 'Already started (−)', seen: 'Shown and not opened (−)',
};
const pct = (n: number) => `${(n * 100).toFixed(1)}%`;
const rate = (a?: Arm) => (a && a.shown ? pct(a.watchedHalf / a.shown) : '—');

/** Administration → Recommendations: the self-tuning feed (recommend/tune.ts). What it learned, the test running, and the controls. */
export function AdminRecTuning() {
  const { locale } = useShell();
  const [d, setD] = useState<Tuning | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const load = useCallback(() => api<Tuning>('/admin/recommendations/tuning').then(setD).catch((e) => setMsg((e as Error).message)), []);
  useEffect(() => { void load(); }, [load]);
  const act = async (path: 'run' | 'reset') => {
    if (path === 'reset' && !window.confirm('Stop any test and go back to the hand-set weights?')) return;
    setBusy(true); setMsg(null);
    try { const r = await api<Record<string, unknown>>(`/admin/recommendations/tuning/${path}`, { method: 'POST', body: {} }); setMsg(JSON.stringify(r)); await load(); } catch (e) { setMsg((e as Error).message); } finally { setBusy(false); }
  };
  if (!d) return msg ? <p role="alert" className="mt-6 text-danger">{msg}</p> : <Icon.Spinner className="mx-auto mt-10 animate-spin text-muted" />;

  const progress = Math.min(1, d.samples.labelled / d.samples.needed);
  const t = d.testing?.result;
  const stage = !d.settings.enabled ? 'Off (REC_TUNING=off)' : d.testing ? 'Testing new weights on half the viewers' : d.samples.labelled < d.samples.needed ? 'Collecting what people watch' : 'Ready to learn tonight';
  const keys = Object.keys(d.hand);
  return (
    <div className="space-y-5 py-6" data-testid="admin-rec-tuning">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-[22px] font-semibold tracking-tight">Self-tuning recommendations</h2>
          <p className="mt-1 max-w-2xl text-[14px] text-muted">Every night the feed learns from what people watched past half, tests the new weights on half the signed-in viewers, and keeps them only if they clearly win. Fair first chances, variety and "Not for me" are never changed by learning.</p>
        </div>
        <div className="flex gap-2">
          <button type="button" disabled={busy} onClick={() => void act('run')} className="flex h-10 items-center gap-2 rounded-xl bg-ink px-4 text-[14px] font-semibold text-bg disabled:opacity-50"><Icon.Trail size={16} />Run now</button>
          <button type="button" disabled={busy || (!d.live && !d.testing)} onClick={() => void act('reset')} className="h-10 rounded-xl bg-surface px-4 text-[14px] font-semibold hover:bg-surface-hover disabled:opacity-50">Back to hand-set</button>
        </div>
      </div>
      {msg && <p className="rounded-xl bg-surface px-4 py-2 font-mono text-[12px] text-muted">{msg}</p>}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Tile label="Stage" value={stage} small />
        <Tile label="Cards labelled" value={d.samples.labelled.toLocaleString(locale)} sub={`${d.samples.last7Days.toLocaleString(locale)} recorded in 7 days · ${d.settings.samplePercent}% of viewers`} />
        <Tile label="Watched past half" value={d.samples.labelled ? pct(d.samples.watchedHalf / d.samples.labelled) : '—'} sub="of labelled cards" />
        <Tile label="Weights in use" value={d.live ? 'Learned' : 'Hand-set'} sub={d.live ? `since ${timeAgo(d.live.decidedAt ?? d.live.createdAt, locale)}` : 'until a test wins'} />
      </div>

      {!d.testing && d.samples.labelled < d.samples.needed && (
        <section className="rounded-2xl border border-line bg-elevated p-4">
          <p className="text-[14px] font-medium">Learning starts at {d.samples.needed.toLocaleString(locale)} labelled cards</p>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-surface"><div className="h-full rounded-full bg-gradient-to-r from-brand to-accent" style={{ width: `${Math.max(2, progress * 100)}%` }} /></div>
          <p className="mt-1 text-[12px] text-muted">{Math.round(progress * 100)}% · cards are labelled two days after they are shown</p>
        </section>
      )}

      {d.testing && (
        <section className="rounded-2xl border border-brand/40 bg-brand-soft/40 p-4 sm:p-5">
          <h3 className="flex items-center gap-2 text-[16px] font-bold"><span className="h-2.5 w-2.5 animate-pulse rounded-full bg-brand" />Test running · day {t?.days ?? 0} of at least {d.settings.testDays}</h3>
          <p className="mt-1 text-[13px] text-muted">{d.testing.note}</p>
          <div className="mt-3 grid gap-3 sm:grid-cols-3">
            <Tile label="Live weights: watched past half" value={rate(t?.live)} sub={`${(t?.live.shown ?? 0).toLocaleString(locale)} cards`} />
            <Tile label="New weights: watched past half" value={rate(t?.test)} sub={`${(t?.test.shown ?? 0).toLocaleString(locale)} cards`} />
            <Tile label="Difference" value={t ? `${t.lift >= 0 ? '+' : ''}${(t.lift * 100).toFixed(1)}%` : '—'} sub={t ? `${t.why} (z = ${t.z.toFixed(2)}; 1.96 needed)` : 'Results after the first night'} />
          </div>
        </section>
      )}

      <section className="rounded-2xl border border-line bg-elevated p-4 sm:p-5">
        <h3 className="text-[16px] font-bold">Weights</h3>
        <div className="mt-3 overflow-x-auto"><table className="w-full min-w-[560px] text-left text-[14px]">
          <thead className="text-[12px] text-muted"><tr><th className="pb-2 font-medium">Part</th><th className="pb-2 text-right font-medium">Hand-set</th><th className="pb-2 text-right font-medium">Live</th>{d.testing && <th className="pb-2 text-right font-medium">Testing</th>}</tr></thead>
          <tbody className="divide-y divide-line">{keys.map((k) => {
            const live = d.live?.weights[k] ?? d.hand[k];
            const test = d.testing?.weights[k];
            return (
              <tr key={k}><td className="py-1.5 pr-3">{NAMES[k] ?? k}</td><td className="py-1.5 text-right tabular-nums text-muted">{d.hand[k]}</td><td className="py-1.5 text-right font-medium tabular-nums">{live}</td>
                {d.testing && <td className={`py-1.5 text-right font-semibold tabular-nums ${test === undefined || test === live ? '' : test > live ? 'text-emerald-600' : 'text-danger'}`}>{test ?? '—'}</td>}</tr>
            );
          })}</tbody>
        </table></div>
      </section>

      {!!d.history.length && (
        <section className="rounded-2xl border border-line bg-elevated p-4 sm:p-5">
          <h3 className="text-[16px] font-bold">Past tests</h3>
          <ul className="mt-2 divide-y divide-line text-[14px]">{d.history.map((h) => (
            <li key={h.id} className="flex flex-wrap items-baseline gap-x-3 py-2"><span className="font-medium">{h.result?.why ?? h.note ?? 'Retired'}</span>
              {h.result && <span className="text-muted">{rate(h.result.live)} → {rate(h.result.test)} ({h.result.lift >= 0 ? '+' : ''}{(h.result.lift * 100).toFixed(1)}%)</span>}
              <span className="ml-auto text-[12px] text-faint">{timeAgo(h.decidedAt ?? h.createdAt, locale)}</span></li>
          ))}</ul>
        </section>
      )}
    </div>
  );
}

function Tile({ label, value, sub, small }: { label: string; value: string; sub?: string; small?: boolean }) {
  return <div className="rounded-2xl border border-line bg-elevated p-4"><p className="text-[13px] font-medium text-muted">{label}</p><p className={`mt-1 font-display font-extrabold tabular-nums ${small ? 'text-[16px] leading-snug' : 'text-[26px]'}`}>{value}</p>{sub && <p className="mt-0.5 text-[12px] text-muted">{sub}</p>}</div>;
}
