import { normalizeEmail, adEconomics } from '@getplay/shared';
import { validEncoderUrl } from '../live/encoder';

/**
 * Configuration from environment variables, checked once at start-up. A missing or unsafe setting stops the API
 * with a message that names it, instead of failing later on a user's request.
 */
export interface SafetyConfig {
  /** Reports from this many different accounts (at least a day old) hide a video until a moderator reviews it; 0 = never. Child-safety reports: 2. */
  reportHoldThreshold: number;
  /** Optional outside matching service: POST { videoId, sha256, md5, durationSeconds, frames: [base64 JPEG] } → { match, label? }. */
  scanUrl: string | null;
  scanToken: string | null;
  timeoutMs: number;
  /** When the scanner cannot be reached: hold the upload (true) or let it through (false, default). */
  failClosed: boolean;
  /** Uploads a day for accounts in their first week. */
  newAccountDailyUploads: number;
  /** The engine that looks at pictures and text beyond the built-in rules (safety/engines.ts). */
  engine: 'none' | 'openai' | 'http';
  openaiKey: string | null;
  /** For tests and proxies; the OpenAI moderation endpoint by default. */
  openaiUrl: string | null;
  /**
   * Without an engine that looks at pictures, which new videos a person checks before they can be seen:
   * 'new' (default) videos of Spaces under a week old or with fewer than 3 published videos, 'all', or 'none'.
   */
  unscannedReview: 'new' | 'all' | 'none';
  /** For tests and proxies: where the Anthropic API is (its own address by default). */
  anthropicUrl: string | null;
  /** Comments the AI moderator checks per day at most (0: no limit); over it, low-risk comments get the word rules only. */
  aiCommentsPerDay: number;
}

/** Prices and payment providers (see ENVIRONMENT.md → Payments). Money is in US cents unless named otherwise. */
export interface BillingConfig {
  premiumUsdCents: number;
  /** Creator pass per YEAR: needed to upload after a channel's free videos (Premium includes it). */
  creatorPassUsdCents: number;
  /** Uploads a Creator pass allows in any 365 days (Premium: no limit). */
  creatorPassVideosPerYear: number;
  /** Plus (no ads, every quality) per month, and in some countries. */
  plusUsdCents: number;
  plusByCountry: Record<string, number>;
  /** Family & TV (Plus for the holder and up to `familySeats - 1` members) per month, and in some countries. */
  familyUsdCents: number;
  familyByCountry: Record<string, number>;
  familySeats: number;
  /** Share of Plus and Family money paid to creators by members' watch time, in basis points (5000 = 50%). */
  subscriptionCreatorShareBps: number;
  /** Airtel Money Collections (Airtel Africa Open API). The charge is in `currency`, at `perUsd` units of it for one US dollar. */
  airtel: { baseUrl: string; clientId: string; clientSecret: string; country: string; currency: string; perUsd: number } | null;
  /** Videos every channel can upload without the pass; 0 = the pass is needed from the first upload. */
  creatorFreeVideos: number;
  /** Premium per month in some countries (ISO 3166-1 alpha-2 → US cents), e.g. lower where incomes are lower. */
  premiumByCountry: Record<string, number>;
  adDayUsdCents: number;
  /** What 1,000 ad views cost; a campaign's funds buy `budget * 1000 / adCpmUsdCents` views. */
  adCpmUsdCents: number;
  /** Smallest amount of funds a campaign can start with. */
  adMinBudgetUsdCents: number;
  /** Cost assumptions used for the price floor; unknown costs never imply profitability. */
  adEconomics?: import("@getplay/shared").AdCostModel;
  /** Verified business badge, per year (paid after an administrator checked the business). */
  verificationUsdCents: number;
  /** Smallest balance a creator can withdraw. */
  payoutMinUsdCents: number;
  payouts?: { rwfPerUsd: number; feeRwf: number } | null;
  payoutSandbox?: { secretKey: string } | null;
  /** MTN MoMo Collections (request to pay). The charge is in `currency`, at `perUsd` units of it for one US dollar. */
  momo: { baseUrl: string; subscriptionKey: string; apiUser: string; apiKey: string; targetEnvironment: string; currency: string; perUsd: number } | null;
  /** Flutterwave Standard checkout (cards worldwide, and mobile money in many countries). Charged in US dollars. */
  flutterwave: { baseUrl: string; secretKey: string; webhookHash: string | null } | null;
}

/** Live streaming (see DEPLOYMENT.md → Live). */
export interface LiveConfig {
  browserLimit: number;
  turn: { urls: string[]; secret: string } | null;
  /** Encoder address shown to creators for OBS and TV encoders, e.g. rtmp://live.freeme.example/live (null: browser only). */
  rtmpUrl: string | null;
  /** Shared secret in nginx-rtmp's on_publish / on_publish_done callback addresses. */
  rtmpSecret: string | null;
  /** Where nginx-rtmp writes HLS (hls_path, with hls_nested on), on the server running the worker. */
  rtmpHlsDir: string | null;
}

export interface AppConfig {
  nodeEnv: 'development' | 'test' | 'production';
  port: number;
  /** json: one JSON object per line (production default, for log collectors); text: readable lines. */
  logFormat: 'json' | 'text';
  /** Public origin of the web app (https://freeme.example). Cookies, redirects and the CSRF check use it. */
  appUrl: string;
  /**
   * Where the Android app (APK) is downloaded when no administrator uploaded one (ANDROID.md): the "Android app"
   * workflow publishes each build there. ANDROID_APK_URL, else the project's GitHub release; "off" turns it off.
   */
  androidApkUrl: string | null;
  /** Extra origins allowed to send state-changing requests (comma-separated), e.g. a staging web app. */
  extraOrigins: string[];
  databaseUrl: string;
  redisUrl: string | null;
  /** 32+ random characters; signs the short-lived OAuth state cookie and keys the sign-in code hashes. */
  sessionSecret: string;
  sessionTtlDays: number;
  /** Seconds each API process keeps a session and its account (auth/session-cache.ts); 0 = read them every request. */
  sessionCacheSeconds: number;
  /** Header the CDN or proxy puts the visitor's country in (ISO 3166-1), e.g. cf-ipcountry; used only to count playback quality per country. */
  geoCountryHeader: string | null;
  /** Videos kept in the recommendation feature store (the active part of the catalogue, most watched first). */
  recActiveMax: number;
  /** Self-tuning recommendations (recommend/tune.ts): share of signed-in viewers whose cards are recorded, how many labelled cards before learning, how long a test runs at least. */
  recTuning: { enabled: boolean; samplePercent: number; minSamples: number; testDays: number };
  google: { clientId: string; clientSecret: string } | null;
  mail: { transport: 'smtp' | 'console' | 'memory'; from: string; smtp: { host: string; port: number; secure: boolean; user?: string; pass?: string } | null };
  /** Accounts that are administrators (their email addresses). Applied each time they sign in. */
  adminEmails: string[];
  /** Number of proxies in front of the API (Caddy = 1), so client IPs come from X-Forwarded-For. */
  trustProxy: number;
  docsEnabled: boolean;
  /** How long answers that are the same for everyone (home shelves, trending) are reused, in seconds; 0 = never (tests). */
  feedCacheSeconds: number;
  /** Bearer token for /api/metrics and the worker's metrics port (Prometheus); null turns /api/metrics off. */
  metricsToken: string | null;
  /** Port where the worker serves its metrics (bind it to the private network); null: none. */
  workerMetricsPort: number | null;
  /** Address the worker's metrics port listens on: its private network address (default: this machine only). */
  workerMetricsHost: string;
  media: MediaConfig;
  safety: SafetyConfig;
  /** Uploading needs an invitation or an application an administrator approved (CREATOR_APPROVAL, on unless set to 'off'). */
  creatorApprovalRequired: boolean;
  /**
   * Google video ads (Ad Manager / AdSense for video, played in our own player with Google's IMA SDK). `vastTagUrl` is
   * the ad tag Google gives you; slots that no business campaign fills are offered to Google. null: Google ads are off.
   */
  googleAds: { vastTagUrl: string | null };
  /** To join monetisation: watch hours in the last 365 days and followers (0: not required). */
  monetisation: { minWatchHours: number; minFollowers: number; minMomentViews: number };
  /**
   * Sparks (engagement/sparks.ts): the monthly allowance (free accounts, Premium), the most one account can give one
   * Space in a month, and when a Spark counts for pay (account age, seconds of the video watched). The community pool:
   * the creators' share of the money recorded for a month, and how it is split (watch time / Sparks / views, in bps).
   */
  sparks: { free: number; premium: number; perCreator: number; minAccountDays: number; minWatchSeconds: number; poolBps: number; weights: { watch: number; sparks: number; views: number } };
  /**
   * Which views count (media/view-quality.ts). checks 'full': a play ticket and real watching time are required, and
   * invalid traffic is recorded instead of counted; 'off' (tests only): the player's word is taken.
   */
  /** Paid Spaces: Getplay's part of each membership, in basis points (MEMBERSHIP_FEE_BPS; 0 = all to the creator). */
  membershipFeeBps: number;
  views: { checks: 'full' | 'off'; maxPerNetworkPerVideo: number; maxPerAccountPerDay: number; allowAutomated: boolean; momentLoopsPerDay: number };
  /** Who runs the service, shown on the legal pages and in notices (see ENVIRONMENT.md). */
  legal: LegalConfig;
  billing: BillingConfig;
  live: LiveConfig;
}

export interface LegalConfig {
  operatorName: string;
  contactEmail: string | null;
  /** Where copyright notices and counter-notices go (also the designated agent's address). */
  copyrightEmail: string | null;
  postalAddress: string | null;
  /** Country whose law governs the Terms, e.g. "Rwanda". */
  jurisdiction: string | null;
}

/** Where videos live and how they are processed (see ENVIRONMENT.md). */
export interface MediaConfig {
  /** s3: any S3-compatible object storage (Hetzner Object Storage, MinIO, ...). local: a folder, for development and tests. */
  driver: 's3' | 'local';
  s3: { endpoint: string; region: string; bucket: string; accessKeyId: string; secretAccessKey: string; forcePathStyle: boolean } | null;
  localDir: string;
  /** Public base address of the pub/ prefix (the CDN). Local driver: served by the API under /api/storage/local/pub. */
  publicBaseUrl: string;
  maxUploadBytes: number;
  /** Automatic captions with whisper.cpp on the media server; null turns them off. */
  whisper: { bin: string; model: string; threads: number } | null;
  /** With whisper: also English captions (Whisper's translation) for videos spoken in another language. */
  englishCaptions: boolean;
  /** Size of each upload part (S3 needs 5 MiB+, at most 10,000 parts). */
  partBytes: number;
  scratchDir: string;
  ffmpegPath: string;
  ffprobePath: string;
  /** x264 preset: faster presets transcode quicker at a slightly larger size. */
  preset: string;
  /** x264 preset for 1080p and above, the rungs that cost the most CPU. */
  presetHigh: string;
  /** libx264 (CPU), or a GPU encoder: nvenc (NVIDIA) or qsv (Intel Quick Sync). Falls back to libx264 if it fails. */
  encoder: 'libx264' | 'nvenc' | 'qsv';
  /** Use the upload's own H.264 for the top rung when it is already suitable (no re-encoding). */
  copyTopRung: boolean;
  /**
   * Popularity-based encoding: 1080p and above are made only once a video has this many views (Premium creators'
   * uploads get them at once). Most uploads are rarely watched, so their most expensive rungs are never paid for.
   * 0 makes every quality straight away.
   */
  hdMinViews: number;
  /** Highest quality (short side, e.g. 720) in the master playlist free viewers get; 0 = no limit. Premium sees all. */
  freeMaxShort: number;
  /**
   * Delete a ready video's original upload after this many days (0 = keep forever). Its renditions stay; a video that
   * did not reach HD_MIN_VIEWS by then keeps its qualities up to 720p for good. Originals are often the largest file.
   */
  sourceRetentionDays: number;
  /**
   * Storage a Space may keep (renditions plus originals still kept), in bytes; 0 = no limit. Premium Spaces get
   * `storageQuotaPremiumBytes`. Ads do not count. Uploads that would go over are refused before they start.
   */
  storageQuotaBytes: number;
  storageQuotaPremiumBytes: number;
  /**
   * AV1 renditions for popular videos (see media/av1.ts): about a third fewer bytes than H.264 for the same picture,
   * for viewers whose device decodes AV1. Made once a video has `minViews` views; minViews 0 turns AV1 off.
   */
  av1: { minViews: number; preset: number; crf: number };
  /** Per-title encoding (media/per-title.ts): choose each video's CRF from samples. */
  perTitle: boolean;
  workerConcurrency: number;
  upgradeConcurrency: number;
  /** Long videos are encoded in pieces any worker server can take (see media/chunks.ts). */
  chunked: boolean;
  /** Videos at least this long (seconds) are encoded in pieces. */
  chunkMinSeconds: number;
  /** Length of one piece in seconds (even, so keyframes stay on the 2-second grid). */
  chunkSeconds: number;
  /** Pieces one worker process encodes at the same time. */
  chunkConcurrency: number;
  /** BullMQ key prefix (lets tests run beside a real queue). */
  queuePrefix: string;
}

export class ConfigError extends Error {}

/** "RW=300, KE=500" → { RW: 300, KE: 500 }; null when malformed. Empty → {}. */
export function parseCountryPrices(raw: string): Record<string, number> | null {
  const out: Record<string, number> = {};
  for (const part of raw.split(',').map((p) => p.trim()).filter(Boolean)) {
    const m = /^([A-Za-z]{2})\s*=\s*(\d{1,7})$/.exec(part);
    if (!m || Number(m[2]) < 1) return null;
    out[m[1].toUpperCase()] = Number(m[2]);
  }
  return out;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const problems: string[] = [];
  const nodeEnv = (env.NODE_ENV === 'production' || env.NODE_ENV === 'test' ? env.NODE_ENV : 'development') as AppConfig['nodeEnv'];
  const prod = nodeEnv === 'production';
  const need = (k: string) => { const v = env[k]?.trim(); if (!v) problems.push(`${k} is required.`); return v ?? ''; };

  const appUrl = (env.APP_URL?.trim() || (prod ? '' : 'http://localhost:3000')).replace(/\/+$/, '');
  if (!appUrl) problems.push('APP_URL is required (the public address of the web app).');
  else if (!/^https?:\/\/[^/]+$/.test(appUrl)) problems.push('APP_URL must be an origin such as https://freeme.example, without a path.');
  else if (prod && !appUrl.startsWith('https://')) problems.push('APP_URL must use https in production.');

  const databaseUrl = need('DATABASE_URL');
  const metricsToken = env.METRICS_TOKEN?.trim() || null;
  if (metricsToken && metricsToken.length < 24) problems.push('METRICS_TOKEN must have at least 24 characters.');
  const workerMetricsPort = env.WORKER_METRICS_PORT?.trim() ? Number(env.WORKER_METRICS_PORT) : null;
  if (workerMetricsPort !== null && !(Number.isInteger(workerMetricsPort) && workerMetricsPort > 0 && workerMetricsPort < 65536)) problems.push('WORKER_METRICS_PORT must be a port number.');
  if (workerMetricsPort !== null && !metricsToken) problems.push('WORKER_METRICS_PORT needs METRICS_TOKEN.');
  const sessionSecret = env.SESSION_SECRET?.trim() || (prod ? '' : 'development-only-session-secret-change-me-0000');
  if (sessionSecret.length < 32) problems.push('SESSION_SECRET must have at least 32 characters.');
  if (prod && /development-only/.test(sessionSecret)) problems.push('SESSION_SECRET must be set in production.');

  const googleId = env.GOOGLE_CLIENT_ID?.trim();
  const googleSecret = env.GOOGLE_CLIENT_SECRET?.trim();
  if (!!googleId !== !!googleSecret) problems.push('Set both GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET, or neither.');

  const transport = (env.MAIL_TRANSPORT?.trim() || (env.SMTP_HOST ? 'smtp' : prod ? 'smtp' : 'console')) as AppConfig['mail']['transport'];
  if (!['smtp', 'console', 'memory'].includes(transport)) problems.push('MAIL_TRANSPORT must be smtp, console or memory.');
  if (prod && transport !== 'smtp') problems.push('Production sends sign-in codes by SMTP: set SMTP_HOST (MAIL_TRANSPORT=console only prints codes, for development).');
  const smtp = transport === 'smtp'
    ? { host: need('SMTP_HOST'), port: Number(env.SMTP_PORT || 587), secure: env.SMTP_SECURE === 'true' || env.SMTP_PORT === '465', user: env.SMTP_USER || undefined, pass: env.SMTP_PASS || undefined }
    : null;
  const from = env.MAIL_FROM?.trim() || (prod ? '' : 'Getplay <no-reply@localhost>');
  if (!from) problems.push('MAIL_FROM is required, e.g. "Getplay <no-reply@freeme.example>".');

  const adminEmails = (env.ADMIN_EMAILS ?? '').split(',').map((e) => normalizeEmail(e)).filter((e): e is string => !!e);
  const extraOrigins = (env.EXTRA_ORIGINS ?? '').split(',').map((o) => o.trim().replace(/\/+$/, '')).filter(Boolean);

  const driver = (env.STORAGE_DRIVER?.trim() || (prod ? 's3' : 'local')) as MediaConfig['driver'];
  if (!['s3', 'local'].includes(driver)) problems.push('STORAGE_DRIVER must be s3 or local.');
  if (prod && driver !== 's3') problems.push('Production stores videos in object storage: set STORAGE_DRIVER=s3 and the S3_* variables.');
  const s3 = driver === 's3'
    ? { endpoint: need('S3_ENDPOINT'), region: env.S3_REGION?.trim() || 'us-east-1', bucket: need('S3_BUCKET'), accessKeyId: need('S3_ACCESS_KEY'), secretAccessKey: need('S3_SECRET_KEY'), forcePathStyle: env.S3_FORCE_PATH_STYLE !== 'false' }
    : null;
  const vastTagUrl = env.GOOGLE_VAST_TAG_URL?.trim() || null;
  if (vastTagUrl) {
    let u: URL | null = null;
    try { u = new URL(vastTagUrl); } catch { /* reported below */ }
    // Only Google's ad servers: a mistyped or hostile address must not put someone else's ads in the player.
    if (!u || u.protocol !== 'https:' || !/^(pubads\.g\.doubleclick\.net|googleads\.g\.doubleclick\.net)$/.test(u.hostname)) problems.push('GOOGLE_VAST_TAG_URL must be an https address on pubads.g.doubleclick.net or googleads.g.doubleclick.net (the ad tag from Google Ad Manager).');
  }
  const mib = (k: string, d: number) => Math.round((Number(env[k]) > 0 ? Number(env[k]) : d) * 1024 * 1024);
  const partBytes = mib('UPLOAD_PART_MB', 16);
  if (partBytes < 5 * 1024 * 1024) problems.push('UPLOAD_PART_MB must be at least 5.');
  const maxUploadBytes = mib('MAX_UPLOAD_MB', 20 * 1024);
  if (Math.ceil(maxUploadBytes / partBytes) > 10_000) problems.push('MAX_UPLOAD_MB / UPLOAD_PART_MB must not exceed 10,000 parts.');
  const publicBaseUrl = (env.MEDIA_PUBLIC_BASE_URL?.trim() || (driver === 'local' ? `${appUrl}/api/storage/local/pub` : '')).replace(/\/+$/, '');
  if (driver === 's3' && !publicBaseUrl) problems.push('MEDIA_PUBLIC_BASE_URL is required (the CDN address of the pub/ prefix).');
  const presets = ['ultrafast', 'superfast', 'veryfast', 'faster', 'fast', 'medium', 'slow'];
  for (const k of ['TRANSCODE_PRESET', 'TRANSCODE_PRESET_HIGH']) if (env[k]?.trim() && !presets.includes(env[k]!.trim())) problems.push(`${k} must be one of ${presets.join(', ')}.`);
  if (env.VIDEO_ENCODER?.trim() && !['libx264', 'nvenc', 'qsv'].includes(env.VIDEO_ENCODER.trim())) problems.push('VIDEO_ENCODER must be libx264, nvenc or qsv.');
  const count = (k: string, d: number) => { const v = env[k]?.trim(); if (!v) return d; const n = Number(v); if (!Number.isSafeInteger(n) || n < 0) { problems.push(`${k} must be a whole number of 0 or more.`); return d; } return n; };
  const hdMinViews = count('HD_MIN_VIEWS', 100);
  const freeMaxShort = count('FREE_MAX_QUALITY', 720);
  const av1Preset = count('AV1_PRESET', 8);
  if (av1Preset > 13) problems.push('AV1_PRESET must be from 0 (slowest, smallest) to 13 (fastest).');
  const av1Crf = count('AV1_CRF', 32);
  if (av1Crf < 10 || av1Crf > 55) problems.push('AV1_CRF must be from 10 to 55.');
  if (freeMaxShort && ![144, 240, 360, 480, 720, 1080, 1440, 2160].includes(freeMaxShort)) problems.push('FREE_MAX_QUALITY must be 0 (no limit) or one of 144, 240, 360, 480, 720, 1080, 1440, 2160.');
  const media: MediaConfig = {
    driver, s3, localDir: env.LOCAL_STORAGE_DIR?.trim() || './.data/storage', publicBaseUrl, maxUploadBytes, partBytes,
    scratchDir: env.SCRATCH_DIR?.trim() || '/tmp/freeme-scratch', ffmpegPath: env.FFMPEG_PATH?.trim() || 'ffmpeg', ffprobePath: env.FFPROBE_PATH?.trim() || 'ffprobe',
    preset: env.TRANSCODE_PRESET?.trim() || 'veryfast', presetHigh: env.TRANSCODE_PRESET_HIGH?.trim() || 'superfast',
    copyTopRung: env.COPY_TOP_RUNG !== 'false',
    hdMinViews, freeMaxShort, sourceRetentionDays: count('SOURCE_RETENTION_DAYS', 0),
    storageQuotaBytes: count('STORAGE_QUOTA_GB', 50) * 1e9, storageQuotaPremiumBytes: count('STORAGE_QUOTA_PREMIUM_GB', 500) * 1e9,
    av1: { minViews: count('AV1_MIN_VIEWS', 500), preset: av1Preset, crf: av1Crf },
    perTitle: env.PER_TITLE_ENCODING !== 'false',
    chunked: env.CHUNKED_ENCODING !== 'false', chunkMinSeconds: Math.max(10, Number(env.CHUNK_MIN_SECONDS) || 120),
    chunkSeconds: Math.max(4, Math.round((Number(env.CHUNK_SECONDS) || 30) / 2) * 2), chunkConcurrency: Math.max(1, Number(env.CHUNK_CONCURRENCY) || 1),
    encoder: (['nvenc', 'qsv'].includes(env.VIDEO_ENCODER?.trim() ?? '') ? env.VIDEO_ENCODER!.trim() : 'libx264') as MediaConfig['encoder'], workerConcurrency: Math.max(1, Number(env.WORKER_CONCURRENCY) || 2), upgradeConcurrency: Math.max(1, Math.floor(Number(env.WORKER_UPGRADE_CONCURRENCY) || 1)), queuePrefix: env.QUEUE_PREFIX?.trim() || 'fm',
    englishCaptions: env.AUTO_CAPTIONS_ENGLISH !== 'false',
    whisper: env.WHISPER_CPP_PATH?.trim() && env.WHISPER_MODEL?.trim()
      ? { bin: env.WHISPER_CPP_PATH.trim(), model: env.WHISPER_MODEL.trim(), threads: Math.max(1, Number(env.WHISPER_THREADS) || 4) } : null,
  };
  if (!!env.WHISPER_CPP_PATH?.trim() !== !!env.WHISPER_MODEL?.trim()) problems.push('Set both WHISPER_CPP_PATH and WHISPER_MODEL for automatic captions, or neither.');
  if (prod && !env.REDIS_URL) problems.push('REDIS_URL is required in production (rate limits, video jobs and view counts).');

  const email = (k: string) => { const v = env[k]?.trim(); if (v && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) problems.push(`${k} must be an email address.`); return v || null; };
  const legal: LegalConfig = {
    operatorName: env.LEGAL_OPERATOR_NAME?.trim() || 'Getplay', contactEmail: email('LEGAL_CONTACT_EMAIL'), copyrightEmail: email('COPYRIGHT_EMAIL'),
    postalAddress: env.LEGAL_POSTAL_ADDRESS?.trim() || null, jurisdiction: env.LEGAL_JURISDICTION?.trim() || null,
  };

  const cents = (k: string, d: number) => { const v = env[k]?.trim(); if (!v) return d; const n = Number(v); if (!Number.isInteger(n) || n < 1) problems.push(`${k} must be a whole number of US cents (e.g. 1000 for $10).`); return n; };
  const momoKeys = ['MOMO_SUBSCRIPTION_KEY', 'MOMO_API_USER', 'MOMO_API_KEY'];
  const momoSet = momoKeys.filter((k) => env[k]?.trim());
  if (momoSet.length && momoSet.length < momoKeys.length) problems.push(`Set all of ${momoKeys.join(', ')} for MTN MoMo, or none.`);
  const momoCurrency = (env.MOMO_CURRENCY?.trim() || 'RWF').toUpperCase();
  const perUsd = Number(env.MOMO_RATE_PER_USD);
  if (momoSet.length && momoCurrency !== 'USD' && !(perUsd > 0)) problems.push(`MOMO_RATE_PER_USD is required: how many ${momoCurrency} make one US dollar (prices are set in dollars).`);
  const payoutRate = Number(env.PAYOUT_RWF_PER_USD || 0);
  const payoutFee = Number(env.PAYOUT_FEE_RWF || 0);
  if (!Number.isSafeInteger(payoutRate) || payoutRate < 0 || payoutRate > 1_000_000) problems.push('PAYOUT_RWF_PER_USD must be a whole number from 1 to 1000000, or unset.');
  if (!Number.isSafeInteger(payoutFee) || payoutFee < 0 || payoutFee > 1_000_000) problems.push('PAYOUT_FEE_RWF must be a whole number from 0 to 1000000.');
  const payoutTestKey = env.FLW_PAYOUT_TEST_KEY?.trim() || null;
  if (payoutTestKey && !payoutTestKey.startsWith('FLWSECK_TEST-')) problems.push('FLW_PAYOUT_TEST_KEY must be a Flutterwave TEST key.');
  // Rwanda prices by default (US cents at about RWF 1,450 a dollar): Premium RWF 6,000, Plus RWF 2,500, Family RWF 9,000.
  const countryPrices = (k: string, d: string) => { const v = parseCountryPrices(env[k] ?? d); if (v === null) problems.push(`${k} must look like RW=300,KE=500 (country code = US cents).`); return v ?? {}; };
  const premiumByCountry = countryPrices('PREMIUM_PRICE_BY_COUNTRY', 'RW=414');
  const airtelKeys = ['AIRTEL_CLIENT_ID', 'AIRTEL_CLIENT_SECRET'];
  const airtelSet = airtelKeys.filter((k) => env[k]?.trim());
  if (airtelSet.length === 1) problems.push('Set both AIRTEL_CLIENT_ID and AIRTEL_CLIENT_SECRET for Airtel Money, or neither.');
  const airtelCurrency = (env.AIRTEL_CURRENCY?.trim() || 'RWF').toUpperCase();
  const airtelPerUsd = Number(env.AIRTEL_RATE_PER_USD || env.MOMO_RATE_PER_USD || 0);
  if (airtelSet.length === 2 && airtelCurrency !== 'USD' && !(airtelPerUsd > 0)) problems.push(`AIRTEL_RATE_PER_USD (or MOMO_RATE_PER_USD) is required: how many ${airtelCurrency} make one US dollar.`);
  const shareBps = Math.round(Number(env.SUBSCRIPTION_CREATOR_SHARE_PERCENT ?? 50) * 100);
  if (!(shareBps >= 0 && shareBps <= 10_000)) problems.push('SUBSCRIPTION_CREATOR_SHARE_PERCENT must be from 0 to 100.');
  const adCost = env.AD_COST_PER_1000_USD_CENTS?.trim() ? count('AD_COST_PER_1000_USD_CENTS', 0) : null;
  const adFeeBps = count('AD_PAYMENT_FEE_BPS', 600);
  const adMarginBps = count('AD_TARGET_MARGIN_BPS', 1000);
  if (adCost !== null && adCost > 10_000_000) problems.push('AD_COST_PER_1000_USD_CENTS must not exceed 10000000.');
  if (adFeeBps + adMarginBps >= 3000) problems.push('AD_PAYMENT_FEE_BPS + AD_TARGET_MARGIN_BPS must be below 3000 (Getplay retains 30%).');
  const billing: BillingConfig = {
    adEconomics: { costPer1000UsdCents: adCost, paymentFeeBps: adFeeBps, targetMarginBps: adMarginBps },
    premiumByCountry,
    creatorPassUsdCents: cents('CREATOR_PASS_PRICE_USD_CENTS', 200), creatorFreeVideos: count('CREATOR_FREE_VIDEOS', 3),
    creatorPassVideosPerYear: count('CREATOR_PASS_VIDEOS_PER_YEAR', 50),
    plusUsdCents: cents('PLUS_PRICE_USD_CENTS', 300), plusByCountry: countryPrices('PLUS_PRICE_BY_COUNTRY', 'RW=172'),
    familyUsdCents: cents('FAMILY_PRICE_USD_CENTS', 1200), familyByCountry: countryPrices('FAMILY_PRICE_BY_COUNTRY', 'RW=621'),
    familySeats: Math.max(2, Math.min(10, count('FAMILY_SEATS', 4))),
    subscriptionCreatorShareBps: shareBps,
    airtel: airtelSet.length === 2 ? {
      baseUrl: (env.AIRTEL_BASE_URL?.trim() || 'https://openapiuat.airtel.africa').replace(/\/+$/, ''), clientId: env.AIRTEL_CLIENT_ID!.trim(), clientSecret: env.AIRTEL_CLIENT_SECRET!.trim(),
      country: (env.AIRTEL_COUNTRY?.trim() || 'RW').toUpperCase(), currency: airtelCurrency, perUsd: airtelCurrency === 'USD' ? 1 : airtelPerUsd,
    } : null,
    premiumUsdCents: cents('PREMIUM_PRICE_USD_CENTS', 1000), adDayUsdCents: cents('AD_PRICE_PER_DAY_USD_CENTS', 300), adCpmUsdCents: cents('AD_CPM_USD_CENTS', 100), adMinBudgetUsdCents: cents('AD_MIN_BUDGET_USD_CENTS', 200), verificationUsdCents: cents('VERIFICATION_PRICE_USD_CENTS', 1000), payoutMinUsdCents: cents('PAYOUT_MINIMUM_USD_CENTS', 1000),
    payouts: payoutRate > 0 ? { rwfPerUsd: payoutRate, feeRwf: payoutFee } : null,
    payoutSandbox: payoutTestKey ? { secretKey: payoutTestKey } : null,
    momo: momoSet.length === momoKeys.length ? {
      baseUrl: (env.MOMO_BASE_URL?.trim() || 'https://sandbox.momodeveloper.mtn.com').replace(/\/+$/, ''), subscriptionKey: env.MOMO_SUBSCRIPTION_KEY!.trim(),
      apiUser: env.MOMO_API_USER!.trim(), apiKey: env.MOMO_API_KEY!.trim(), targetEnvironment: env.MOMO_TARGET_ENVIRONMENT?.trim() || 'sandbox',
      currency: momoCurrency, perUsd: momoCurrency === 'USD' ? 1 : perUsd,
    } : null,
    flutterwave: env.FLW_SECRET_KEY?.trim() ? { baseUrl: (env.FLW_BASE_URL?.trim() || 'https://api.flutterwave.com').replace(/\/+$/, ''), secretKey: env.FLW_SECRET_KEY.trim(), webhookHash: env.FLW_WEBHOOK_HASH?.trim() || null } : null,
  };

  const rtmpUrl = env.LIVE_RTMP_URL?.trim() || null;
  if (rtmpUrl && !validEncoderUrl(rtmpUrl)) problems.push('LIVE_RTMP_URL must be an rtmp:// or rtmps:// server URL with an application path, without credentials, query parameters or fragments.');
  const rtmpSecret = env.LIVE_RTMP_SECRET?.trim() || null;
  if (rtmpUrl && (!rtmpSecret || rtmpSecret.length < 24)) problems.push('LIVE_RTMP_SECRET (24+ random characters) is required with LIVE_RTMP_URL.');
  const browserLimit = Number(env.LIVE_BROWSER_LIMIT ?? 3);
  if (!Number.isInteger(browserLimit) || browserLimit < 1) problems.push('LIVE_BROWSER_LIMIT must be a positive integer.');
  const turnUrls = (env.LIVE_TURN_URLS ?? '').split(',').map((url) => url.trim()).filter(Boolean);
  const turnSecret = env.LIVE_TURN_SECRET?.trim() || '';
  if (turnUrls.some((url) => !/^turns?:[^\s]+$/.test(url))) problems.push('LIVE_TURN_URLS must contain TURN URLs.');
  if ((turnUrls.length && turnSecret.length < 24) || (!turnUrls.length && turnSecret)) problems.push('Configure LIVE_TURN_URLS together with a LIVE_TURN_SECRET of at least 24 characters.');
  const turn = turnUrls.length ? { urls: turnUrls, secret: turnSecret } : null;
  const live: LiveConfig = { turn, browserLimit, rtmpUrl, rtmpSecret, rtmpHlsDir: env.LIVE_RTMP_HLS_DIR?.trim() || null };

  try { adEconomics(billing.adCpmUsdCents, billing.adEconomics); }
  catch (e) { problems.push(`Advertising cost model: ${(e as Error).message}`); }
  const sparks = sparksConfig(env, problems);
  if (problems.length) throw new ConfigError(`Getplay API configuration:\n- ${problems.join('\n- ')}`);
  const apk = env.ANDROID_APK_URL?.trim();
  const androidApkUrl = apk === 'off' ? null : apk || (nodeEnv === 'test' ? null : 'https://github.com/stevy304/Free-me/releases/download/android-latest/free-me.apk');
  return {
    androidApkUrl,
    nodeEnv, port: Number(env.PORT || 4000), logFormat: env.LOG_FORMAT === 'json' || (prod && env.LOG_FORMAT !== 'text') ? 'json' : 'text', appUrl, extraOrigins, databaseUrl, redisUrl: env.REDIS_URL?.trim() || null, sessionSecret,
    sessionTtlDays: Math.min(90, Math.max(1, Number(env.SESSION_TTL_DAYS || 30))),
    geoCountryHeader: env.GEO_COUNTRY_HEADER === 'none' ? null : (env.GEO_COUNTRY_HEADER?.trim().toLowerCase() || 'cf-ipcountry'),
    recActiveMax: Math.max(1000, count('REC_ACTIVE_MAX', 200_000)),
    recTuning: { enabled: env.REC_TUNING !== 'off', samplePercent: Math.min(100, count('REC_SAMPLE_PERCENT', 20)), minSamples: Math.max(1000, count('REC_TUNE_MIN_SAMPLES', 50_000)), testDays: Math.max(1, count('REC_TEST_DAYS', 7)) },
    sessionCacheSeconds: nodeEnv === 'test' && !env.SESSION_CACHE_SECONDS ? 0 : Math.min(60, count('SESSION_CACHE_SECONDS', 15)),
    google: googleId && googleSecret ? { clientId: googleId, clientSecret: googleSecret } : null,
    mail: { transport, from, smtp }, adminEmails, trustProxy: Number(env.TRUST_PROXY ?? (prod ? 1 : 0)), feedCacheSeconds: nodeEnv === 'test' && !env.FEED_CACHE_SECONDS ? 0 : count('FEED_CACHE_SECONDS', 60), metricsToken, workerMetricsPort, workerMetricsHost: env.WORKER_METRICS_HOST?.trim() || '127.0.0.1',
    docsEnabled: env.API_DOCS === 'true' || (!prod && env.API_DOCS !== 'false'),
    media, legal, billing, live,
    membershipFeeBps: Math.min(5000, count('MEMBERSHIP_FEE_BPS', 0)),
    // YouTube's Partner Programme: 1,000 followers and 4,000 public watch hours in 12 months, or 10 million Moments views in 90 days.
    views: {
      checks: env.VIEW_CHECKS === 'off' && nodeEnv !== 'production' ? 'off' : 'full',
      maxPerNetworkPerVideo: Math.max(1, count('VIEW_MAX_PER_NETWORK_PER_VIDEO', 100)), maxPerAccountPerDay: Math.max(1, count('VIEW_MAX_PER_ACCOUNT_PER_DAY', 300)), momentLoopsPerDay: Math.max(1, count('VIEW_MOMENT_LOOPS_PER_DAY', 20)),
      allowAutomated: env.VIEWS_ALLOW_AUTOMATED === 'true' && nodeEnv !== 'production',
    },
    monetisation: { minWatchHours: count('MONETISE_MIN_WATCH_HOURS', 4000), minFollowers: count('MONETISE_MIN_FOLLOWERS', 1000), minMomentViews: count('MONETISE_MIN_MOMENT_VIEWS', 10_000_000) },
    googleAds: { vastTagUrl },
    sparks,
    creatorApprovalRequired: env.CREATOR_APPROVAL?.trim().toLowerCase() !== 'off',
    safety: {
      scanUrl: env.SAFETY_SCAN_URL?.trim() || null, scanToken: env.SAFETY_SCAN_TOKEN?.trim() || null,
      timeoutMs: Math.max(1000, Number(env.SAFETY_SCAN_TIMEOUT_MS) || 60_000), failClosed: env.SAFETY_SCAN_FAIL_CLOSED === 'true',
      newAccountDailyUploads: Math.max(1, Number(env.NEW_ACCOUNT_DAILY_UPLOADS) || 5),
      reportHoldThreshold: count('REPORT_HOLD_THRESHOLD', 5),
      engine: (['openai', 'http'].includes(env.SAFETY_ENGINE?.trim() ?? '') ? env.SAFETY_ENGINE!.trim() : env.SAFETY_SCAN_URL?.trim() ? 'http' : 'none') as SafetyConfig['engine'],
      openaiKey: env.SAFETY_OPENAI_KEY?.trim() || null, anthropicUrl: env.SAFETY_ANTHROPIC_URL?.trim() || null, aiCommentsPerDay: Math.max(0, Number(env.SAFETY_AI_COMMENTS_PER_DAY) || 0), openaiUrl: env.SAFETY_OPENAI_URL?.trim() || null,
      unscannedReview: (['new', 'all', 'none'].includes(env.SAFETY_UNSCANNED_REVIEW?.trim() ?? '') ? env.SAFETY_UNSCANNED_REVIEW!.trim() : 'none') as SafetyConfig['unscannedReview'],
    },
  };
}

export const APP_CONFIG = Symbol('APP_CONFIG');

/** SPARKS_* and COMMUNITY_POOL_* (ENVIRONMENT.md). */
function sparksConfig(env: NodeJS.ProcessEnv, problems: string[]): AppConfig['sparks'] {
  const int = (name: string, fallback: number) => {
    const raw = env[name]?.trim();
    if (!raw) return fallback;
    const n = Number(raw);
    if (!Number.isInteger(n) || n < 0) { problems.push(`${name} must be a whole number of 0 or more.`); return fallback; }
    return n;
  };
  const percent = int('COMMUNITY_POOL_CREATOR_PERCENT', 55);
  if (percent > 100) problems.push('COMMUNITY_POOL_CREATOR_PERCENT must be 100 or less.');
  const parts = (env.COMMUNITY_POOL_WEIGHTS?.trim() || '60,25,15').split(',').map((x) => Number(x.trim()));
  if (parts.length !== 3 || parts.some((x) => !Number.isFinite(x) || x < 0) || parts.reduce((a, b) => a + b, 0) !== 100) {
    problems.push('COMMUNITY_POOL_WEIGHTS must be three percentages adding up to 100: watch time, Sparks, views (e.g. 60,25,15).');
  }
  const [watch = 60, sparks = 25, views = 15] = parts;
  return {
    free: int('SPARKS_FREE_PER_MONTH', 100), premium: int('SPARKS_PREMIUM_PER_MONTH', 500), perCreator: Math.max(1, int('SPARKS_PER_CREATOR_MONTH', 20)),
    minAccountDays: int('SPARKS_MIN_ACCOUNT_DAYS', 7), minWatchSeconds: int('SPARKS_MIN_WATCH_SECONDS', 30),
    poolBps: Math.min(100, percent) * 100, weights: { watch: watch * 100, sparks: sparks * 100, views: views * 100 },
  };
}
