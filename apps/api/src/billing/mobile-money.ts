import type { PrismaClient } from '@prisma/client';
import type { AppConfig } from '../config/config';
import { saveSecrets, secret } from '../settings/secrets';
import { createMomoSandboxUser, ProviderError } from './providers';
import type { EffectiveBilling } from './settings';

/**
 * MTN MoMo and Airtel Money set up from Administration → Secrets alone. The administrator pastes the keys; on save
 * the server asks MTN and Airtel which of their environments accepts them (live first, then the sandbox), makes the
 * MTN sandbox API user and key itself when only the subscription key was given, and switches the method on.
 *
 * Sandbox: test money only. MTN's sandbox charges in EUR; Airtel's (UAT) in RWF. Live: real money in RWF.
 */
export type Mode = 'sandbox' | 'live';
export interface Connection { ok: boolean; mode: Mode | null; message: string; checkedAt: string; madeSandboxKeys?: boolean }
export interface MobileMoneyState { momo?: Connection; airtel?: Connection }

const KEY = 'payments:mobile';
export const MOBILE_MONEY_SECRETS = ['MOMO_SUBSCRIPTION_KEY', 'MOMO_API_USER', 'MOMO_API_KEY', 'AIRTEL_CLIENT_ID', 'AIRTEL_CLIENT_SECRET'] as const;

/** Addresses (overridable for tests and for an operator who is given another one). */
export const hosts = () => ({
  momoSandbox: (process.env.MOMO_SANDBOX_URL || 'https://sandbox.momodeveloper.mtn.com').replace(/\/+$/, ''),
  momoLive: (process.env.MOMO_LIVE_URL || 'https://proxy.momoapi.mtn.com').replace(/\/+$/, ''),
  airtelSandbox: (process.env.AIRTEL_SANDBOX_URL || 'https://openapiuat.airtel.africa').replace(/\/+$/, ''),
  airtelLive: (process.env.AIRTEL_LIVE_URL || 'https://openapi.airtel.africa').replace(/\/+$/, ''),
});
/** MTN's code for Rwanda's live environment (X-Target-Environment). */
const MOMO_LIVE_TARGET = process.env.MOMO_LIVE_TARGET || 'mtnrwanda';
/** RWF for one US dollar when nothing else says (prices are set in dollars). */
const RWF_PER_USD = 1450;
/** EUR for one US dollar in MTN's sandbox (test money; only the order of magnitude matters). */
const EUR_PER_USD = 0.92;

/** Bumped when the keys or their check change, so every Billing in this process reloads at once. */
let version = 0;
export const mobileMoneyVersion = () => version;

async function load(prisma: Pick<PrismaClient, 'appSetting'>): Promise<MobileMoneyState> {
  const row = await prisma.appSetting.findUnique({ where: { key: KEY } }).catch(() => null);
  return (row?.value as MobileMoneyState | undefined) ?? {};
}
export const mobileMoneyState = load;

async function store(prisma: Pick<PrismaClient, 'appSetting'>, s: MobileMoneyState, by: string) {
  await prisma.appSetting.upsert({ where: { key: KEY }, create: { key: KEY, value: s as object, updatedBy: by }, update: { value: s as object, updatedBy: by } });
  version++;
}

async function post(url: string, init: RequestInit) {
  try { return await fetch(url, { ...init, method: 'POST', signal: AbortSignal.timeout(15_000) }); }
  catch { return null; }
}

/** Does MTN give a token for these keys at `base`? */
async function momoToken(base: string, sub: string, user: string, key: string) {
  const r = await post(`${base}/collection/token/`, { headers: { authorization: `Basic ${Buffer.from(`${user}:${key}`).toString('base64')}`, 'Ocp-Apim-Subscription-Key': sub } });
  return r ? r.ok : null;
}

/** Does Airtel give a token for these keys at `base`? */
async function airtelToken(base: string, id: string, secretKey: string) {
  const r = await post(`${base}/auth/oauth2/token`, { headers: { 'content-type': 'application/json', accept: '*/*' }, body: JSON.stringify({ client_id: id, client_secret: secretKey, grant_type: 'client_credentials' }) });
  return r ? r.ok : null;
}

const now = () => new Date().toISOString();

/**
 * Checks the saved MTN and Airtel keys with the operators and records which environment each works in. Called when
 * an administrator saves or removes one of these keys, and by "Check again".
 */
export async function connectMobileMoney(prisma: Pick<PrismaClient, 'appSetting'>, config: AppConfig, by: string): Promise<MobileMoneyState> {
  const h = hosts();
  const prev = await load(prisma);
  const get = (n: (typeof MOBILE_MONEY_SECRETS)[number]) => secret(prisma, config, n);
  const next: MobileMoneyState = {};

  // MTN MoMo
  const sub = await get('MOMO_SUBSCRIPTION_KEY');
  let user = await get('MOMO_API_USER');
  let key = await get('MOMO_API_KEY');
  if (!sub) {
    // The subscription key went: the sandbox user made from it is of no use any more.
    if (prev.momo?.madeSandboxKeys && (user || key)) await saveSecrets(prisma, config, { MOMO_API_USER: '', MOMO_API_KEY: '' }, by);
  } else if (!user || !key) {
    // Only the subscription key: that is how MTN's sandbox works. Make the API user and key, as its docs say.
    try {
      const made = await createMomoSandboxUser(h.momoSandbox, sub, new URL(config.appUrl).hostname);
      await saveSecrets(prisma, config, { MOMO_API_USER: made.apiUser, MOMO_API_KEY: made.apiKey }, by);
      user = made.apiUser; key = made.apiKey;
      const ok = await momoToken(h.momoSandbox, sub, user, key);
      next.momo = ok
        ? { ok: true, mode: 'sandbox', message: 'Connected to the MTN sandbox (test money, in EUR).', checkedAt: now(), madeSandboxKeys: true }
        : { ok: false, mode: 'sandbox', message: 'The sandbox user was made, but MTN did not give a token yet. Press Check again in a minute.', checkedAt: now(), madeSandboxKeys: true };
    } catch (e) {
      next.momo = { ok: false, mode: null, message: e instanceof ProviderError ? e.message : 'MTN could not be reached. Press Check again in a moment.', checkedAt: now() };
    }
  } else {
    const live = await momoToken(h.momoLive, sub, user, key);
    const sandbox = live ? false : await momoToken(h.momoSandbox, sub, user, key);
    next.momo = live ? { ok: true, mode: 'live', message: 'Connected to MTN MoMo live (real money, in RWF).', checkedAt: now() }
      : sandbox ? { ok: true, mode: 'sandbox', message: 'Connected to the MTN sandbox (test money, in EUR).', checkedAt: now(), madeSandboxKeys: prev.momo?.madeSandboxKeys }
      : { ok: false, mode: null, message: live === null && sandbox === null ? 'MTN could not be reached. Press Check again in a moment.' : 'MTN refused these keys, live and sandbox. Copy the Primary key of your Collections subscription; for live, also the API user and API key MTN gave you.', checkedAt: now() };
  }

  // Airtel Money
  const id = await get('AIRTEL_CLIENT_ID');
  const sec = await get('AIRTEL_CLIENT_SECRET');
  if (id && sec) {
    const live = await airtelToken(h.airtelLive, id, sec);
    const sandbox = live ? false : await airtelToken(h.airtelSandbox, id, sec);
    next.airtel = live ? { ok: true, mode: 'live', message: 'Connected to Airtel Money live (real money, in RWF).', checkedAt: now() }
      : sandbox ? { ok: true, mode: 'sandbox', message: 'Connected to the Airtel sandbox (UAT, test money).', checkedAt: now() }
      : { ok: false, mode: null, message: live === null && sandbox === null ? 'Airtel could not be reached. Press Check again in a moment.' : 'Airtel refused this client ID and secret, live and sandbox. Copy them from your app on developers.airtel.africa.', checkedAt: now() };
  } else if (id || sec) {
    next.airtel = { ok: false, mode: null, message: 'Add both the Airtel client ID and the client secret.', checkedAt: now() };
  }

  await store(prisma, next, by);
  return next;
}

/** Rate for prices set in dollars: what the environment or the pay-by-hand settings say, else 1,450 RWF. */
function rwfPerUsd(eff: EffectiveBilling) {
  return [eff.momo?.currency === 'RWF' ? eff.momo.perUsd : 0, eff.airtel?.currency === 'RWF' ? eff.airtel.perUsd : 0, eff.manual?.currency === 'RWF' ? eff.manual.perUsd : 0].find((n) => n > 0) ?? RWF_PER_USD;
}

/** The payment settings in force, with MTN and Airtel switched on from Administration → Secrets where they connected. */
export async function withMobileMoney(prisma: Pick<PrismaClient, 'appSetting'>, config: AppConfig, eff: EffectiveBilling): Promise<EffectiveBilling> {
  const s = await load(prisma);
  if (!s.momo?.ok && !s.airtel?.ok) return eff;
  const h = hosts();
  const rate = rwfPerUsd(eff);
  const out = { ...eff };
  if (s.momo?.ok && s.momo.mode) {
    const [sub, user, key] = await Promise.all([secret(prisma, config, 'MOMO_SUBSCRIPTION_KEY'), secret(prisma, config, 'MOMO_API_USER'), secret(prisma, config, 'MOMO_API_KEY')]);
    if (sub && user && key) {
      out.momo = s.momo.mode === 'live'
        ? { baseUrl: h.momoLive, subscriptionKey: sub, apiUser: user, apiKey: key, targetEnvironment: MOMO_LIVE_TARGET, currency: 'RWF', perUsd: rate }
        : { baseUrl: h.momoSandbox, subscriptionKey: sub, apiUser: user, apiKey: key, targetEnvironment: 'sandbox', currency: 'EUR', perUsd: EUR_PER_USD };
    }
  }
  if (s.airtel?.ok && s.airtel.mode) {
    const [id, sec] = await Promise.all([secret(prisma, config, 'AIRTEL_CLIENT_ID'), secret(prisma, config, 'AIRTEL_CLIENT_SECRET')]);
    if (id && sec) out.airtel = { baseUrl: s.airtel.mode === 'live' ? h.airtelLive : h.airtelSandbox, clientId: id, clientSecret: sec, country: 'RW', currency: 'RWF', perUsd: rate };
  }
  return out;
}
