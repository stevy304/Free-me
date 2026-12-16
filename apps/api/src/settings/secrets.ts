import type { PrismaClient } from '@prisma/client';
import type { AppConfig } from '../config/config';
import { seal, unseal } from '../billing/settings';

/**
 * Keys for outside services, entered by an administrator (Administration → Secrets) instead of in the servers'
 * environment. Stored encrypted (AES-256-GCM, key derived from SESSION_SECRET), readable only by the API and
 * worker, and never sent back to a browser: the page only learns whether each one is set. A key set in the
 * environment is used when none was saved here.
 */
export const SECRETS = {
  ANTHROPIC_API_KEY: { label: 'Anthropic API key', purpose: 'The AI moderator (Claude) that decides whether videos, comments and transcripts may be shown', pattern: /^sk-ant-[A-Za-z0-9_-]{20,}$/, hint: 'Starts with sk-ant-' },
  SAFETY_OPENAI_KEY: { label: 'OpenAI API key', purpose: 'Optional second opinion on pictures (OpenAI moderation model)', pattern: /^sk-[A-Za-z0-9_-]{20,}$/, hint: 'Starts with sk-' },
  SAFETY_SCAN_TOKEN: { label: 'Outside scanner token', purpose: 'Sent to the fingerprint or picture scanner at SAFETY_SCAN_URL (for example a child-safety hash-matching partner)', pattern: /^\S{8,}$/, hint: 'At least 8 characters' },
  MOMO_SUBSCRIPTION_KEY: { label: 'MTN MoMo subscription key', purpose: 'The Primary key of your Collections subscription (momodeveloper.mtn.com → Profile for the sandbox; the MoMo partner portal for live). On its own it sets up the sandbox', pattern: /^[a-f0-9]{32}$/i, hint: '32 letters and digits' },
  MOMO_API_USER: { label: 'MTN MoMo API user', purpose: 'Live only: the API user MTN gives you. Leave it empty for the sandbox; Getplay makes one', pattern: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, hint: 'Like 1b2c3d4e-…' },
  MOMO_API_KEY: { label: 'MTN MoMo API key', purpose: 'Live only: the API key MTN gives you with the API user', pattern: /^[a-f0-9]{32}$/i, hint: '32 letters and digits' },
  AIRTEL_CLIENT_ID: { label: 'Airtel Money client ID', purpose: 'From your app on developers.airtel.africa (Collections). Sandbox (UAT) or live keys both work: Getplay finds out which', pattern: /^[\w-]{8,100}$/, hint: 'Letters, digits and dashes' },
  AIRTEL_CLIENT_SECRET: { label: 'Airtel Money client secret', purpose: 'Shown next to the client ID on developers.airtel.africa', pattern: /^[\w-]{8,100}$/, hint: 'Letters, digits and dashes' },
  GPU_START_URL: { label: 'GPU start link', purpose: 'Starts a rented GPU (Modal) when uploads pile up; it stops by itself when the queue is empty. The link Modal prints after "modal deploy"', pattern: /^https:\/\/\S+$/, hint: 'Starts with https://' },
  GPU_START_TOKEN: { label: 'GPU start password', purpose: 'A long random password the GPU start link checks; put the same one in the Modal secret as GPU_START_TOKEN', pattern: /^\S{16,}$/, hint: 'At least 16 characters, no spaces' },
} as const;
export type SecretName = keyof typeof SECRETS;
export const SECRET_NAMES = Object.keys(SECRETS) as SecretName[];

const KEY = 'secrets';
type Stored = Partial<Record<SecretName, { value: string; updatedAt: string; updatedBy: string }>>;

let cache: { at: number; values: Partial<Record<SecretName, string>> } | null = null;
const TTL_MS = 30_000;

async function stored(prisma: Pick<PrismaClient, 'appSetting'>): Promise<Stored> {
  const row = await prisma.appSetting.findUnique({ where: { key: KEY } }).catch(() => null);
  return (row?.value as Stored | undefined) ?? {};
}

/** The value of a secret: saved in the app, else the environment, else null. Kept 30 s in each process. */
export async function secret(prisma: Pick<PrismaClient, 'appSetting'>, config: AppConfig, name: SecretName): Promise<string | null> {
  if (!cache || Date.now() - cache.at > TTL_MS) {
    const s = await stored(prisma);
    const values: Partial<Record<SecretName, string>> = {};
    for (const n of SECRET_NAMES) {
      try { const v = s[n] ? unseal(config, s[n]!.value) : ''; if (v) values[n] = v; } catch { /* SESSION_SECRET changed since it was saved: treat as not set */ }
    }
    cache = { at: Date.now(), values };
  }
  return cache.values[name] ?? (process.env[name]?.trim() || null);
}

/** What the administration page may know: set or not, where from, when. Never the values. */
export async function secretStatus(prisma: Pick<PrismaClient, 'appSetting'>, config: AppConfig) {
  const s = await stored(prisma);
  return SECRET_NAMES.map((name) => {
    let saved = false;
    try { saved = !!(s[name] && unseal(config, s[name]!.value)); } catch { saved = false; }
    const env = !!process.env[name]?.trim();
    return { name, label: SECRETS[name].label, purpose: SECRETS[name].purpose, hint: SECRETS[name].hint,
      set: saved || env, source: saved ? 'app' as const : env ? 'environment' as const : null, updatedAt: saved ? s[name]!.updatedAt : null };
  });
}

/** Saves the given secrets (others unchanged); an empty string removes one. Returns the names changed. */
export async function saveSecrets(prisma: Pick<PrismaClient, 'appSetting'>, config: AppConfig, values: Partial<Record<SecretName, string>>, by: string): Promise<SecretName[]> {
  const s = await stored(prisma);
  const changed: SecretName[] = [];
  for (const [name, raw] of Object.entries(values) as Array<[SecretName, string]>) {
    const v = raw.trim();
    if (!v) { if (s[name]) { delete s[name]; changed.push(name); } continue; }
    s[name] = { value: seal(config, v), updatedAt: new Date().toISOString(), updatedBy: by };
    changed.push(name);
  }
  if (changed.length) await prisma.appSetting.upsert({ where: { key: KEY }, create: { key: KEY, value: s as object, updatedBy: by }, update: { value: s as object, updatedBy: by } });
  cache = null;
  return changed;
}

export const forgetSecrets = () => { cache = null; };
