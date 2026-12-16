import type { Prisma } from '@prisma/client';
import type { AppConfig } from '../config/config';
import type { PrismaService } from '../database/prisma.service';

/**
 * Video and audio ad networks that fill the ad slots no local business campaign takes, set in Administration →
 * Ad networks (saved there wins over the environment). None of this is secret: ad tags appear in every page that
 * plays the ads.
 *
 * Every network is a VAST tag played in our own player with Google's IMA SDK, so ads look and behave the same
 * whoever sold them. For each slot the player asks the enabled networks in order and plays the first ad it gets:
 * video networks while watching, audio networks for podcasts and "Sound only" (a sound clip costs a fraction of
 * the data). Only linear ads (before or part-way through), never pop-ups, pop-unders or redirect links.
 */
export type AdFormat = 'video' | 'audio';
export const PRESET_IDS = ['google', 'adsterra', 'inmobi', 'adswizz', 'triton', 'custom'] as const;
export type PresetId = (typeof PRESET_IDS)[number];

export interface Preset {
  id: PresetId; name: string; formats: AdFormat[];
  /** Hosts a tag must be on (null: any public https host). */
  hosts: RegExp | null;
  /** Typical pay per 1,000 ads started, US cents, as a starting point for the estimate. */
  ecpmUsdCents: number;
  signUp: string; howToTag: string; payout: string;
}

export const PRESETS: Record<PresetId, Preset> = {
  google: { id: 'google', name: 'Google Ad Manager', formats: ['video', 'audio'], hosts: /^(pubads\.g\.doubleclick\.net|googleads\.g\.doubleclick\.net)$/, ecpmUsdCents: 50,
    signUp: 'https://admanager.google.com', howToTag: 'Inventory → Ad units → new video (or audio) ad unit → Tags → Google Publisher Tag for video → copy the VAST tag. AdSense for video closed on 31 May 2026: Ad Manager is the way to get Google video and audio ads.',
    payout: 'Monthly, once the balance (Ad Manager + AdSense + AdMob together) passes the threshold; by bank transfer where Google offers it for a Rwandan address. Needs an AdSense or AdMob account linked.' },
  adsterra: { id: 'adsterra', name: 'Adsterra', formats: ['video'], hosts: null, ecpmUsdCents: 25,
    signUp: 'https://adsterra.com/publishers/', howToTag: 'Add the website, choose the VAST / video pre-roll format, copy the VAST link. Approval is usually quick, with no minimum traffic.',
    payout: 'Twice a month: from $5 by WebMoney or Paxum, $100 by Payoneer, USDT or wire transfer. Check the ads it plays: quality varies.' },
  inmobi: { id: 'inmobi', name: 'InMobi', formats: ['video'], hosts: null, ecpmUsdCents: 40,
    signUp: 'https://www.inmobi.com/publishers', howToTag: 'Ask the InMobi account team for a linear VAST tag (VAST up to 4.1, https). Easier once the app is on Google Play.',
    payout: 'Monthly by wire transfer or Payoneer, from about $50.' },
  adswizz: { id: 'adswizz', name: 'AdsWizz (audio)', formats: ['audio'], hosts: null, ecpmUsdCents: 100,
    signUp: 'https://www.adswizz.com', howToTag: 'Audio ad platform for podcasts and streams: ask for a VAST audio tag for your podcast inventory.',
    payout: 'By agreement with AdsWizz; usually needs steady podcast listening first.' },
  triton: { id: 'triton', name: 'Triton Digital (audio)', formats: ['audio'], hosts: null, ecpmUsdCents: 100,
    signUp: 'https://www.tritondigital.com', howToTag: 'Audio exchange for podcasts and radio: ask for a VAST audio tag.',
    payout: 'By agreement with Triton; usually needs steady podcast listening first.' },
  custom: { id: 'custom', name: 'Other network (VAST)', formats: ['video', 'audio'], hosts: null, ecpmUsdCents: 25,
    signUp: '', howToTag: 'Any network that gives a VAST 2, 3 or 4 tag over https: a direct advertiser, a local agency, a programmatic partner.',
    payout: 'As agreed with that network.' },
};

export interface AdNetwork { id: string; preset: PresetId; name: string; format: AdFormat; url: string; ecpmUsdCents: number; enabled: boolean }
export interface AdNetworks {
  networks: AdNetwork[];
  /** /ads.txt (the website) and /app-ads.txt (the Android app's listing): who may sell our ads. Networks check them before they pay. */
  adsTxt: string[];
  appAdsTxt: string[];
  /** The AdSense banner under the video, from the environment only (ADSENSE_CLIENT, ADSENSE_SLOT_WATCH). */
  adsenseClient: string | null;
  adsenseSlotWatch: string | null;
}

export const AD_NETWORKS_KEY = 'ads:networks';
export const MAX_NETWORKS = 10;
const ID = /^[a-z0-9-]{1,24}$/;
const ADS_TXT_LINE = /^[\w.-]+,\s*[\w-]+,\s*(DIRECT|RESELLER)(,\s*\w+)?$/i;

function tagProblem(preset: Preset, url: string): string | null {
  let u: URL;
  try { u = new URL(url); } catch { return `${preset.name}: the ad tag is not a web address.`; }
  if (u.protocol !== 'https:') return `${preset.name}: the ad tag must start with https://.`;
  if (preset.hosts && !preset.hosts.test(u.hostname)) return `${preset.name}: paste the tag from Google Ad Manager (pubads.g.doubleclick.net).`;
  // Never an address inside our own network.
  if (/^(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(u.hostname) || u.hostname.endsWith('.local') || u.hostname.endsWith('.internal')) return `${preset.name}: that address is not a public ad server.`;
  return null;
}

/** Problems with a set of values, in plain words (empty: all good). */
export function adNetworkProblems(v: Pick<AdNetworks, 'networks' | 'adsTxt' | 'appAdsTxt'>): string[] {
  const problems: string[] = [];
  if (v.networks.length > MAX_NETWORKS) problems.push(`At most ${MAX_NETWORKS} networks.`);
  const ids = new Set<string>();
  for (const n of v.networks) {
    const p = PRESETS[n.preset];
    if (!p) { problems.push('Unknown network type.'); continue; }
    if (!ID.test(n.id) || ids.has(n.id)) problems.push(`${p.name}: bad or repeated id.`);
    ids.add(n.id);
    if (!n.name || n.name.length > 40) problems.push(`${p.name}: a name of up to 40 characters.`);
    if (!p.formats.includes(n.format)) problems.push(`${n.name}: ${p.name} does not sell ${n.format} ads.`);
    const t = tagProblem(p, n.url);
    if (t) problems.push(t);
    if (!Number.isInteger(n.ecpmUsdCents) || n.ecpmUsdCents < 0 || n.ecpmUsdCents > 100_000) problems.push(`${n.name}: expected pay per 1,000 ads in whole US cents, 0 to 100000.`);
  }
  for (const [file, lines] of [['ads.txt', v.adsTxt], ['app-ads.txt', v.appAdsTxt]] as const) {
    if (lines.length > 50) problems.push(`${file}: 50 lines at most.`);
    for (const l of lines) if (!ADS_TXT_LINE.test(l)) problems.push(`${file} line not understood: "${l.slice(0, 80)}".`);
  }
  return problems;
}

/** The environment's values, used until something is saved in the app. */
function fromEnv(config: AppConfig): AdNetworks {
  const env = process.env;
  const lines = (s: string | undefined) => (s ?? '').split('|').map((l) => l.trim()).filter((l) => ADS_TXT_LINE.test(l));
  const tag = config.googleAds.vastTagUrl;
  return {
    networks: tag ? [{ id: 'google', preset: 'google', name: 'Google Ad Manager', format: 'video', url: tag, ecpmUsdCents: PRESETS.google.ecpmUsdCents, enabled: true }] : [],
    adsTxt: lines(env.ADS_TXT), appAdsTxt: lines(env.APP_ADS_TXT),
    adsenseClient: env.ADSENSE_CLIENT?.trim() || null, adsenseSlotWatch: env.ADSENSE_SLOT_WATCH?.trim() || null,
  };
}

// One cached copy per app configuration (tests run several apps in one process).
let memo = new WeakMap<AppConfig, { at: number; value: AdNetworks }>();
/** Forget the cached copies (after a save, and in tests). */
export function forgetAdNetworks() { memo = new WeakMap(); }

/** Saved values over the environment's, cached 30 s per process: every video page asks for them. */
export async function adNetworks(prisma: PrismaService, config: AppConfig): Promise<AdNetworks> {
  const hit = memo.get(config);
  if (hit && Date.now() - hit.at < 30_000) return hit.value;
  const row = await prisma.appSetting.findUnique({ where: { key: AD_NETWORKS_KEY } }).catch(() => null);
  const saved = (row?.value && typeof row.value === 'object' && !Array.isArray(row.value) ? row.value : {}) as Partial<AdNetworks>;
  const value: AdNetworks = { ...fromEnv(config) };
  if (Array.isArray(saved.networks)) value.networks = saved.networks.filter((n) => PRESETS[n.preset] && !tagProblem(PRESETS[n.preset], n.url));
  if (Array.isArray(saved.adsTxt)) value.adsTxt = saved.adsTxt;
  if (Array.isArray(saved.appAdsTxt)) value.appAdsTxt = saved.appAdsTxt;
  memo.set(config, { at: Date.now(), value });
  return value;
}

export async function saveAdNetworks(prisma: PrismaService, value: Pick<AdNetworks, 'networks' | 'adsTxt' | 'appAdsTxt'>, userId: string) {
  const json = { networks: value.networks, adsTxt: value.adsTxt, appAdsTxt: value.appAdsTxt } as unknown as Prisma.InputJsonValue;
  await prisma.appSetting.upsert({ where: { key: AD_NETWORKS_KEY }, create: { key: AD_NETWORKS_KEY, value: json, updatedBy: userId }, update: { value: json, updatedBy: userId } });
  forgetAdNetworks();
}

/** Redis counter for ads one network started on one UTC day (kept 40 days). */
export const adNetworkDayKey = (id: string, day: Date) => `adnet:${id}:${day.toISOString().slice(0, 10)}`;
export const AD_NETWORK_KEEP_SECONDS = 40 * 86_400;
