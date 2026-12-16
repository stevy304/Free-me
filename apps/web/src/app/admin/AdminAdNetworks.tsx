'use client';

import { useEffect, useState } from 'react';
import * as Icon from '@/components/icons';
import { AreaChart } from '@/components/charts/Mini';
import { api } from '@/lib/client-api';
import { adManagerProblems, adManagerTag, googleAdsTxtLine, setupFromTags, type AdManagerSetup } from '@/lib/ad-manager';

type Format = 'video' | 'audio';
interface Preset { id: string; name: string; formats: Format[]; ecpmUsdCents: number; signUp: string; howToTag: string; payout: string; googleOnly: boolean }
interface Net { id: string; preset: string; name: string; format: Format; url: string; ecpmUsdCents: number; enabled: boolean; started?: number; estimatedUsdCents?: number; daily?: number[] }
interface View { networks: Net[]; adsTxt: string[]; appAdsTxt: string[]; days: string[]; presets: Preset[] }
interface Draft extends Net { ecpm: string }

const usd = (cents: number) => `$${(cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const field = 'h-11 w-full rounded-xl border border-line bg-bg px-3 text-[15px] outline-none placeholder:text-faint focus:border-brand';
const toDraft = (n: Net): Draft => ({ ...n, ecpm: (n.ecpmUsdCents / 100).toFixed(2) });
const cents = (s: string) => Math.round(Number(s.replace(',', '.')) * 100);

/** Networks that pay for ads but cannot fill Getplay's video and audio slots, and why: so nobody loses a week finding out. */
const NOT_HERE: { name: string; why: string }[] = [
  { name: 'Meta Audience Network', why: 'Stopped paying for websites and in-stream video in April 2020. It now pays only inside native apps (Android or iOS SDK, bidding only). Getplay\'s app shows the website inside an app window, so Meta has nothing to fill until there is a native player.' },
  { name: 'Google AdMob, AppLovin, Unity Ads', why: 'Native app SDKs for banners, interstitials and rewarded ads. They do not give a VAST tag for our player. Google demand already comes through Ad Manager.' },
  { name: 'Google AdSense', why: 'Display ads for web pages; AdSense for video closed on 31 May 2026. Link AdSense to Ad Manager instead: that is what gives video and audio ads.' },
  { name: 'PropellerAds, Monetag, BidVertiser, MGID', why: 'Mainly pop-unders, push, direct links and native widgets. They are not video or audio ads and make the site feel unsafe, so Getplay does not run them. If one of them offers a real VAST tag, add it as "Other network".' },
];

/**
 * Administration → Ad networks: video and audio networks that fill the ad slots no local business buys, in order;
 * ads.txt and app-ads.txt; and what each network started and should earn.
 */
export function AdminAdNetworks() {
  const [view, setView] = useState<View | null>(null);
  const [nets, setNets] = useState<Draft[]>([]);
  const [adsTxt, setAdsTxt] = useState('');
  const [appAdsTxt, setAppAdsTxt] = useState('');
  const [addPreset, setAddPreset] = useState('google');
  const [addFormat, setAddFormat] = useState<Format>('video');
  const [open, setOpen] = useState<string | null>(null);
  const [gam, setGam] = useState<AdManagerSetup>({ networkCode: '', videoUnit: '', audioUnit: '', publisherId: '' });
  const [gamNote, setGamNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = (v: View) => {
    setView(v); setNets(v.networks.map(toDraft)); setAdsTxt(v.adsTxt.join('\n')); setAppAdsTxt(v.appAdsTxt.join('\n')); setDirty(false);
    setGam(setupFromTags(v.networks.find((n) => n.id === 'google-video')?.url, v.networks.find((n) => n.id === 'google-audio')?.url, v.adsTxt));
  };
  useEffect(() => { api<View>('/admin/ad-networks').then(load).catch((e: Error) => setError(e.message)); }, []);

  const touch = () => { setDirty(true); setNotice(null); };
  const change = (id: string, patch: Partial<Draft>) => { touch(); setNets((l) => l.map((n) => (n.id === id ? { ...n, ...patch } : n))); };
  const move = (i: number, d: -1 | 1) => { touch(); setNets((l) => { const c = [...l]; [c[i], c[i + d]] = [c[i + d], c[i]]; return c; }); };
  const remove = (id: string) => { touch(); setNets((l) => l.filter((n) => n.id !== id)); };
  const preset = (id: string) => view?.presets.find((p) => p.id === id);
  const chosen = preset(addPreset);

  /** Google Ad Manager first: builds its video (and audio) networks at the top of the list, and the ads.txt lines. */
  const useGoogle = () => {
    const problems = adManagerProblems(gam);
    if (problems.length) { setGamNote(problems.join(' ')); return; }
    const make = (format: Format, unit: string): Draft => {
      const old = nets.find((n) => n.id === `google-${format}`);
      return toDraft({ id: `google-${format}`, preset: 'google', name: `Google Ad Manager (${format})`, format, url: adManagerTag(gam.networkCode, unit, format), ecpmUsdCents: old ? cents(old.ecpm) : (format === 'audio' ? 100 : 50), enabled: old?.enabled ?? true });
    };
    const google = [make('video', gam.videoUnit), ...(gam.audioUnit.trim() ? [make('audio', gam.audioUnit)] : [])];
    setNets((l) => [...google, ...l.filter((n) => n.id !== 'google-video' && n.id !== 'google-audio')]);
    if (gam.publisherId.trim()) {
      const line = googleAdsTxtLine(gam.publisherId);
      const withLine = (text: string) => [line, ...text.split('\n').map((x) => x.trim()).filter((x) => x && !/^google\.com,/i.test(x))].join('\n');
      setAdsTxt(withLine); setAppAdsTxt(withLine);
    }
    touch(); setGamNote('Google Ad Manager is at the top of the list. Press Save to start.');
  };

  const add = () => {
    if (!chosen) return;
    const format = chosen.formats.includes(addFormat) ? addFormat : chosen.formats[0];
    let id = `${chosen.id}-${format}`; let k = 2;
    while (nets.some((n) => n.id === id)) id = `${chosen.id}-${format}-${k++}`;
    const name = chosen.id === 'custom' ? 'Other network' : chosen.formats.length > 1 ? `${chosen.name} (${format})` : chosen.name;
    touch();
    setNets((l) => [...l, toDraft({ id, preset: chosen.id, name, format, url: '', ecpmUsdCents: chosen.ecpmUsdCents, enabled: true })]);
    setOpen(id);
  };

  const save = async () => {
    setBusy(true); setError(null); setNotice(null);
    try {
      const v = await api<View>('/admin/ad-networks', { method: 'PUT', body: {
        networks: nets.map(({ id, preset: p, name, format, url, ecpm, enabled }) => ({ id, preset: p, name, format, url, ecpmUsdCents: cents(ecpm), enabled })),
        adsTxt, appAdsTxt,
      } });
      load(v); setNotice('Saved. Players use the new order within 30 seconds.');
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not save.'); } finally { setBusy(false); }
  };

  if (!view) return <section className="mt-5">{error ? <p role="alert" className="rounded-xl bg-danger/10 px-4 py-3 text-[14px] text-danger">{error}</p> : <p className="flex items-center gap-2 text-muted"><Icon.Spinner size={18} />Loading…</p>}</section>;

  const sum = (f: (n: Net) => number, format?: Format) => view.networks.filter((n) => !format || n.format === format).reduce((a, n) => a + f(n), 0);
  const daily = view.days.map((_, i) => sum((n) => n.daily?.[i] ?? 0));
  const cards = [
    { label: 'Estimated, last 30 days', value: usd(sum((n) => n.estimatedUsdCents ?? 0)), note: 'at the pay you expect per network' },
    { label: 'Video ads started', value: sum((n) => n.started ?? 0, 'video').toLocaleString('en-US'), note: `≈ ${usd(sum((n) => n.estimatedUsdCents ?? 0, 'video'))}` },
    { label: 'Audio ads started', value: sum((n) => n.started ?? 0, 'audio').toLocaleString('en-US'), note: `≈ ${usd(sum((n) => n.estimatedUsdCents ?? 0, 'audio'))}` },
  ];

  return (
    <section className="mt-5 pb-24">
      <h2 className="text-[22px] font-semibold tracking-tight">Ad networks</h2>
      <p className="mt-1 max-w-3xl text-[14px] text-muted">Video and audio ads for the slots no local business buys. The player asks the networks from the top down and plays the first ad it gets: video networks while watching, audio networks for podcasts and Sound only. At most one network ad every 4 minutes per viewer; never on videos made for children or for Plus members; only on monetised creators&apos; videos, who get 70%.</p>

      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        {cards.map((c) => (
          <div key={c.label} className="rounded-2xl border border-line bg-bg p-4">
            <p className="text-[13px] text-muted">{c.label}</p>
            <p className="mt-1 font-display text-[28px] font-extrabold leading-none">{c.value}</p>
            <p className="mt-1.5 text-[13px] text-muted">{c.note}</p>
          </div>
        ))}
      </div>
      <div className="mt-3 rounded-2xl border border-line bg-bg p-4">
        <AreaChart values={daily} labels={view.days} locale="en" height={120} label="Network ads started per day" />
      </div>

      <div className="mt-6 rounded-2xl border border-line bg-bg p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-[17px] font-semibold">Google Ad Manager</h3>
            <p className="mt-1 max-w-2xl text-[14px] text-muted">The main network for video and audio ads. Type four values from your Ad Manager account; Getplay builds the ad tags and the ads.txt lines.</p>
          </div>
          <a href="https://admanager.google.com" target="_blank" rel="noreferrer" className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-surface px-4 text-[14px] font-semibold hover:bg-surface-hover">Open Ad Manager<Icon.ExternalLink size={14} /></a>
        </div>
        <ol className="mt-3 grid gap-1 text-[13.5px] text-muted sm:grid-cols-2">
          <li>1. Create an AdSense account, then sign up for Ad Manager with it.</li>
          <li>2. Inventory → Ad units → New: one for video (e.g. getplay/preroll), one for audio (getplay/podcast).</li>
          <li>3. Admin → Global settings: copy the network code.</li>
          <li>4. AdSense → Account information: copy the publisher ID (pub-…).</li>
        </ol>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {([['networkCode', 'Network code', '21812345678', 'numeric'], ['videoUnit', 'Video ad unit', 'getplay/preroll', 'text'], ['audioUnit', 'Audio ad unit (podcasts)', 'getplay/podcast', 'text'], ['publisherId', 'Publisher ID', 'pub-1234567890123456', 'text']] as const).map(([k, label, ph, mode]) => (
            <label key={k} className="grid gap-1.5 text-[14px] font-medium">{label}
              <input id={`gam-${k}`} value={gam[k]} inputMode={mode} placeholder={ph} onChange={(e) => { setGamNote(null); setGam((g) => ({ ...g, [k]: e.target.value.trim() })); }} className={field} />
            </label>
          ))}
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <button type="button" onClick={useGoogle} className="inline-flex h-11 items-center gap-2 rounded-xl bg-brand px-5 text-[14px] font-semibold text-white hover:brightness-110"><Icon.Check size={17} />Use Google Ad Manager</button>
          {gamNote && <p role="status" className="text-[14px] text-muted">{gamNote}</p>}
        </div>
        <p className="mt-3 text-[13px] text-muted">Payout: monthly once the balance (Ad Manager, AdSense and AdMob together) passes Google&apos;s threshold, to a bank account in your Payments settings. Put a USD account with a SWIFT code there. A PIN arrives by post the first time.</p>
      </div>

      <h3 className="mt-7 text-[17px] font-semibold">Order of networks</h3>
      {nets.length === 0 && <p className="mt-2 rounded-2xl border border-dashed border-line p-5 text-[14px] text-muted">No network yet: only local business ads play. Fill in Google Ad Manager above; add a backup below it later if Google leaves slots empty.</p>}
      <ol className="mt-2 grid gap-2">
        {nets.map((n, i) => {
          const p = preset(n.preset);
          const live = view.networks.find((x) => x.id === n.id);
          const expanded = open === n.id;
          return (
            <li key={n.id} className={`rounded-2xl border bg-bg ${n.enabled ? 'border-line' : 'border-dashed border-line opacity-70'}`}>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2 p-3 sm:p-4">
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-surface text-[13px] font-bold">{i + 1}</span>
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 font-semibold">{n.name}
                    <span className={`rounded-full px-2 py-0.5 text-[11.5px] font-semibold ${n.format === 'audio' ? 'bg-accent/20 text-ink' : 'bg-brand/10 text-brand'}`}>{n.format === 'audio' ? 'Audio' : 'Video'}</span>
                    {!n.url && <span className="rounded-full bg-danger/10 px-2 py-0.5 text-[11.5px] font-semibold text-danger">Needs its tag</span>}
                  </p>
                  <p className="text-[13px] text-muted">{p?.name}{live ? ` · ${(live.started ?? 0).toLocaleString('en-US')} ads in 30 days · ≈ ${usd(live.estimatedUsdCents ?? 0)}` : ' · not saved yet'}</p>
                </div>
                <div className="flex items-center gap-1">
                  <label className="mr-2 flex items-center gap-2 text-[13px] text-muted"><input type="checkbox" checked={n.enabled} onChange={(e) => change(n.id, { enabled: e.target.checked })} className="h-4 w-4 accent-[var(--brand)]" />On</label>
                  <button type="button" onClick={() => move(i, -1)} disabled={i === 0} aria-label={`Move ${n.name} up`} className="grid h-9 w-9 place-items-center rounded-lg hover:bg-surface disabled:opacity-30"><Icon.ChevronUp size={18} /></button>
                  <button type="button" onClick={() => move(i, 1)} disabled={i === nets.length - 1} aria-label={`Move ${n.name} down`} className="grid h-9 w-9 place-items-center rounded-lg hover:bg-surface disabled:opacity-30"><Icon.ChevronDown size={18} /></button>
                  <button type="button" onClick={() => setOpen(expanded ? null : n.id)} aria-expanded={expanded} className="h-9 rounded-lg px-3 text-[13px] font-semibold hover:bg-surface">{expanded ? 'Close' : 'Edit'}</button>
                </div>
              </div>
              {expanded && (
                <div className="grid gap-3 border-t border-line p-3 sm:p-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.8fr)]">
                  <div className="grid content-start gap-3">
                    <label className="grid gap-1.5 text-[14px] font-medium">Name
                      <input id={`an-name-${n.id}`} value={n.name} maxLength={40} onChange={(e) => change(n.id, { name: e.target.value })} className={field} />
                    </label>
                    <label className="grid gap-1.5 text-[14px] font-medium">{n.format === 'audio' ? 'Audio' : 'Video'} ad tag (VAST, https)
                      <input id={`an-url-${n.id}`} value={n.url} inputMode="url" onChange={(e) => change(n.id, { url: e.target.value.trim() })} placeholder={p?.googleOnly ? 'https://pubads.g.doubleclick.net/gampad/ads?iu=…' : 'https://…'} className={field} />
                    </label>
                    <div className="flex flex-wrap items-end gap-3">
                      <label className="grid gap-1.5 text-[14px] font-medium">Expected pay per 1,000 ads (US$)
                        <input id={`an-ecpm-${n.id}`} value={n.ecpm} inputMode="decimal" onChange={(e) => change(n.id, { ecpm: e.target.value })} className={`${field} w-36`} />
                      </label>
                      <button type="button" onClick={() => remove(n.id)} className="h-11 rounded-xl px-4 text-[14px] font-semibold text-danger hover:bg-danger/10">Remove</button>
                    </div>
                  </div>
                  {p && (
                    <div className="grid content-start gap-2 rounded-xl bg-surface p-3 text-[13.5px]">
                      <p><b>Getting the tag.</b> {p.howToTag}</p>
                      <p><b>Payout.</b> {p.payout}</p>
                      {p.signUp && <a href={p.signUp} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold text-brand">Open {p.name}<Icon.ExternalLink size={13} /></a>}
                    </div>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ol>

      <div className="mt-3 flex flex-wrap items-end gap-2 rounded-2xl border border-line bg-bg p-3 sm:p-4">
        <label className="grid gap-1.5 text-[14px] font-medium">Add a network
          <select id="an-add-preset" value={addPreset} onChange={(e) => { setAddPreset(e.target.value); const f = preset(e.target.value)?.formats; if (f && !f.includes(addFormat)) setAddFormat(f[0]); }} className={`${field} min-w-56`}>
            {view.presets.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        <label className="grid gap-1.5 text-[14px] font-medium">Kind
          <select id="an-add-format" value={addFormat} onChange={(e) => setAddFormat(e.target.value as Format)} className={`${field} w-36`}>
            {(chosen?.formats ?? ['video']).map((f) => <option key={f} value={f}>{f === 'audio' ? 'Audio ads' : 'Video ads'}</option>)}
          </select>
        </label>
        <button type="button" onClick={add} className="inline-flex h-11 items-center gap-2 rounded-xl bg-surface px-4 text-[14px] font-semibold hover:bg-surface-hover"><Icon.Plus size={18} />Add</button>
      </div>

      <div className="mt-7 grid gap-4 lg:grid-cols-2">
        {([['ads.txt', 'an-adstxt', adsTxt, setAdsTxt, 'The website. Networks check it before they pay.'], ['app-ads.txt', 'an-appadstxt', appAdsTxt, setAppAdsTxt, 'The Android app: put this site\'s address in the app\'s store listing.']] as const).map(([file, id, value, setter, hint]) => (
          <label key={file} className="grid content-start gap-1.5 rounded-2xl border border-line bg-bg p-4 text-[15px] font-semibold">{file}
            <textarea id={id} value={value} onChange={(e) => { touch(); setter(e.target.value); }} rows={4} placeholder="google.com, pub-1234567890123456, DIRECT, f08c47fec0942fa0"
              className="w-full rounded-xl border border-line bg-bg px-3 py-2.5 font-mono text-[13px] font-normal outline-none placeholder:text-faint focus:border-brand" />
            <span className="text-[13px] font-normal text-muted">{hint} One line per network, as the network gives it. Served at <a href={`/${file}`} target="_blank" rel="noreferrer" className="text-brand">/{file}</a>.</span>
          </label>
        ))}
      </div>

      <h3 className="mt-7 text-[17px] font-semibold">Networks that cannot fill these slots</h3>
      <ul className="mt-2 divide-y divide-line rounded-2xl border border-line bg-bg">
        {NOT_HERE.map((x) => <li key={x.name} className="grid gap-1 p-4 text-[14px] md:grid-cols-[14rem_minmax(0,1fr)]"><b>{x.name}</b><span className="text-muted">{x.why}</span></li>)}
      </ul>

      {(dirty || error || notice) && (
        <div className="sticky bottom-20 z-20 mt-5 flex flex-wrap items-center gap-3 rounded-2xl bg-ink px-4 py-3 text-bg shadow-lg lg:bottom-4">
          <p className="flex-1 text-[14px] font-medium">{error ?? notice ?? 'Unsaved changes'}</p>
          {dirty && <button type="button" onClick={() => load(view)} className="h-10 rounded-xl px-4 text-[14px] font-semibold hover:bg-white/10">Discard</button>}
          {dirty && <button type="button" onClick={() => void save()} disabled={busy} className="inline-flex h-10 items-center gap-2 rounded-xl bg-brand px-5 text-[14px] font-semibold text-white disabled:opacity-60">{busy && <Icon.Spinner size={16} />}Save</button>}
        </div>
      )}
    </section>
  );
}
