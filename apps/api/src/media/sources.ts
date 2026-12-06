import type { PrismaClient } from '@prisma/client';
import type Redis from 'ioredis';

/**
 * Reach, like YouTube Studio's: impressions (a video card shown on screen), the impressions click-through rate, and
 * where views and watch time come from (traffic sources). The same counts, per source, reason and position, tell
 * whether the recommendation weights work (ALGORITHM.md, "Tuning").
 *
 * An impression is a card at least half visible for at least one second (YouTube's rule), counted once per viewer,
 * video and place each hour. Views and watch time keep being counted by media/views.ts; this only adds where they came
 * from. Counts are added up in Redis and written in batches, like views.
 */

/** Where a viewer found the video. The ones with impressions are cards on Getplay's own pages. */
export const SOURCES = ['for-you', 'home', 'subscriptions', 'explore', 'search', 'related', 'channel', 'playlist', 'history', 'moments', 'notifications', 'external', 'direct'] as const;
export type TrafficSource = (typeof SOURCES)[number];
/** Sources that are cards on our pages: only these have impressions, so only these count toward the click-through rate. */
export const CARD_SOURCES: readonly TrafficSource[] = ['for-you', 'home', 'subscriptions', 'explore', 'search', 'related', 'channel', 'playlist', 'history', 'moments'];
/** Why "For you" showed it (recommend/rank.ts); 'none' elsewhere. */
export const REASONS = ['related', 'following', 'topic', 'trending', 'new', 'popular', 'none'] as const;
export type FeedReason = (typeof REASONS)[number];
/** Positions after this one are counted together. */
export const MAX_POSITION = 50;

export interface Attribution { source: TrafficSource; reason: FeedReason; position: number }

export const cleanSource = (s: unknown): TrafficSource => (SOURCES as readonly string[]).includes(s as string) ? s as TrafficSource : 'direct';
export const cleanReason = (r: unknown): FeedReason => (REASONS as readonly string[]).includes(r as string) ? r as FeedReason : 'none';
/** 1-based place in the list; 0 when unknown. */
export const cleanPosition = (p: unknown): number => { const n = Math.floor(Number(p)); return Number.isFinite(n) && n > 0 ? Math.min(MAX_POSITION, n) : 0; };
export const attribution = (a: { source?: unknown; reason?: unknown; position?: unknown } | null | undefined): Attribution => {
  const source = cleanSource(a?.source);
  // A reason and a place only mean something for cards.
  return CARD_SOURCES.includes(source) ? { source, reason: cleanReason(a?.reason), position: cleanPosition(a?.position) } : { source, reason: 'none', position: 0 };
};

/** Per video, day and source: fields `<videoId>|<day>|<source>|<i|v|w>`. */
const PENDING_VIDEO = 'fm:reach:video:pending';
/** Per day, source, reason and position: fields `<day>|<source>|<reason>|<position>|<i|v|w>`. */
const PENDING_FEED = 'fm:reach:feed:pending';
const IMPRESSION_DEDUPE_SECONDS = 3600;
/** How long a counted view remembers its source, so its later watch time is credited to it (as long as the view dedupe). */
const SOURCE_TTL = 6 * 3600;
const ABANDONED_MS = 2 * 60_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const today = () => new Date().toISOString().slice(0, 10);
const srcKey = (videoId: string, viewerKey: string) => `fm:reach:src:${videoId}:${viewerKey}`;

type Counts = { i: number; v: number; w: number };
interface VideoRow { videoId: string; day: string; source: string; i: number; v: number; w: number }
interface FeedRow { day: string; source: string; reason: string; position: number; i: number; v: number; w: number }

export class ReachCounter {
  constructor(private readonly prisma: PrismaClient, private readonly redis: Redis | null) {}

  /** Cards seen by one viewer. Returns how many counted (the rest were seen in the last hour, or not valid). */
  async impressions(viewerKey: string, items: Array<{ videoId: string; source?: unknown; reason?: unknown; position?: unknown }>): Promise<number> {
    const seen = new Set<string>();
    const valid: Array<{ videoId: string } & Attribution> = [];
    for (const item of items.slice(0, 50)) {
      if (!UUID.test(item.videoId)) continue;
      const a = attribution(item);
      if (!CARD_SOURCES.includes(a.source) || seen.has(`${item.videoId}|${a.source}`)) continue;
      seen.add(`${item.videoId}|${a.source}`);
      valid.push({ videoId: item.videoId, ...a });
    }
    if (!valid.length) return 0;
    const day = today();
    if (!this.redis) {
      await this.write(valid.map((x) => ({ videoId: x.videoId, day, source: x.source, i: 1, v: 0, w: 0 })), valid.map((x) => ({ day, source: x.source, reason: x.reason, position: x.position, i: 1, v: 0, w: 0 })));
      return valid.length;
    }
    const dedupe = this.redis.pipeline();
    for (const x of valid) dedupe.set(`fm:reach:imp:${viewerKey}:${x.videoId}:${x.source}`, '1', 'EX', IMPRESSION_DEDUPE_SECONDS, 'NX');
    const results = await dedupe.exec();
    const add = this.redis.pipeline();
    let counted = 0;
    valid.forEach((x, i) => {
      if (results?.[i]?.[1] !== 'OK') return;
      counted++;
      add.hincrby(PENDING_VIDEO, `${x.videoId}|${day}|${x.source}|i`, 1);
      add.hincrby(PENDING_FEED, `${day}|${x.source}|${x.reason}|${x.position}|i`, 1);
    });
    if (counted) await add.exec();
    return counted;
  }

  /** A view media/views.ts just counted: credit it, and the seconds it reported, to where the viewer came from. */
  async view(videoId: string, viewerKey: string, a: Attribution, seconds: number): Promise<void> {
    const w = Math.max(0, Math.round(seconds));
    const day = today();
    if (!this.redis) {
      await this.write([{ videoId, day, source: a.source, i: 0, v: 1, w }], [{ day, source: a.source, reason: a.reason, position: a.position, i: 0, v: 1, w }]);
      this.local.set(srcKey(videoId, viewerKey), { a, expires: Date.now() + SOURCE_TTL * 1000 });
      return;
    }
    const vf = `${videoId}|${day}|${a.source}`;
    const ff = `${day}|${a.source}|${a.reason}|${a.position}`;
    const p = this.redis.pipeline().set(srcKey(videoId, viewerKey), `${a.source}|${a.reason}|${a.position}`, 'EX', SOURCE_TTL)
      .hincrby(PENDING_VIDEO, `${vf}|v`, 1).hincrby(PENDING_FEED, `${ff}|v`, 1);
    if (w) p.hincrby(PENDING_VIDEO, `${vf}|w`, w).hincrby(PENDING_FEED, `${ff}|w`, w);
    await p.exec();
  }

  /** Watch time media/views.ts counted after the view: to the same source as the view. */
  async watch(videoId: string, viewerKey: string, seconds: number): Promise<void> {
    const w = Math.max(0, Math.round(seconds));
    if (!w) return;
    const day = today();
    if (!this.redis) {
      const e = this.local.get(srcKey(videoId, viewerKey));
      if (!e || e.expires <= Date.now()) return;
      await this.write([{ videoId, day, source: e.a.source, i: 0, v: 0, w }], [{ day, source: e.a.source, reason: e.a.reason, position: e.a.position, i: 0, v: 0, w }]);
      return;
    }
    const raw = await this.redis.get(srcKey(videoId, viewerKey));
    if (!raw) return;
    const [source, reason, position] = raw.split('|');
    await this.redis.pipeline().hincrby(PENDING_VIDEO, `${videoId}|${day}|${source}|w`, w).hincrby(PENDING_FEED, `${day}|${source}|${reason}|${position}|w`, w).exec();
  }

  private readonly local = new Map<string, { a: Attribution; expires: number }>();

  /**
   * Writes what is pending to the database, like ViewCounter.flush: each batch is claimed by renaming it, written in
   * one transaction that records its stamp (so a batch is never added twice), and taken again by any worker when the
   * one that claimed it stopped for more than two minutes.
   */
  async flush(now = Date.now()): Promise<number> {
    if (!this.redis) return 0;
    const redis = this.redis;
    const stamp = `${now}-${Math.random().toString(36).slice(2)}`;
    const claim = async (key: string) => { try { await redis.rename(key, `${key}:flushing:${stamp}`); return true; } catch { return false; } };
    const stamps = new Set<string>();
    if ((await Promise.all([claim(PENDING_VIDEO), claim(PENDING_FEED)])).some(Boolean)) stamps.add(stamp);
    for (const base of [PENDING_VIDEO, PENDING_FEED]) {
      let cursor = '0';
      do {
        const [next, keys] = await redis.scan(cursor, 'MATCH', `${base}:flushing:*`, 'COUNT', 100);
        cursor = next;
        for (const k of keys) { const s = k.slice(`${base}:flushing:`.length); if (now - Number(s.split('-')[0]) > ABANDONED_MS) stamps.add(s); }
      } while (cursor !== '0');
    }
    let rows = 0;
    for (const s of stamps) {
      const keys = [`${PENDING_VIDEO}:flushing:${s}`, `${PENDING_FEED}:flushing:${s}`];
      const [video, feed] = await Promise.all(keys.map((k) => redis.hgetall(k)));
      const videoRows = group(video, 3).map(([k, c]) => { const [videoId, day, source] = k; return { videoId, day, source, ...c }; }).filter((r) => UUID.test(r.videoId) && isDay(r.day));
      const feedRows = group(feed, 4).map(([k, c]) => { const [day, source, reason, position] = k; return { day, source, reason, position: cleanPosition(position), ...c }; }).filter((r) => isDay(r.day));
      await this.write(videoRows, feedRows, `reach-${s}`);
      await redis.del(...keys);
      rows += videoRows.length + feedRows.length;
    }
    return rows;
  }

  /** Adds counts to the tables, in one transaction. With `stamp`, a batch already written is skipped. */
  private async write(video: VideoRow[], feed: FeedRow[], stamp?: string) {
    if (!video.length && !feed.length) return;
    await this.prisma.$transaction(async (tx) => {
      if (stamp && !(await tx.$executeRaw`INSERT INTO "CounterFlush" ("stamp") VALUES (${stamp}) ON CONFLICT DO NOTHING`)) return;
      if (video.length) await tx.$executeRaw`
        INSERT INTO "VideoSourceStat" ("videoId", "day", "source", "impressions", "views", "watchSeconds")
        SELECT d."id", d."day", d."source", d."i", d."v", d."w"
        FROM unnest(${video.map((r) => r.videoId)}::text[], ${video.map((r) => r.day)}::date[], ${video.map((r) => r.source)}::text[], ${video.map((r) => r.i)}::int[], ${video.map((r) => r.v)}::int[], ${video.map((r) => r.w)}::bigint[]) AS d("id", "day", "source", "i", "v", "w")
        WHERE EXISTS (SELECT 1 FROM "Video" x WHERE x."id" = d."id")
        ON CONFLICT ("videoId", "day", "source") DO UPDATE SET "impressions" = "VideoSourceStat"."impressions" + EXCLUDED."impressions",
          "views" = "VideoSourceStat"."views" + EXCLUDED."views", "watchSeconds" = "VideoSourceStat"."watchSeconds" + EXCLUDED."watchSeconds"`;
      if (feed.length) await tx.$executeRaw`
        INSERT INTO "FeedStat" ("day", "source", "reason", "position", "impressions", "views", "watchSeconds")
        SELECT d."day", d."source", d."reason", d."position", d."i", d."v", d."w"
        FROM unnest(${feed.map((r) => r.day)}::date[], ${feed.map((r) => r.source)}::text[], ${feed.map((r) => r.reason)}::text[], ${feed.map((r) => r.position)}::int[], ${feed.map((r) => r.i)}::int[], ${feed.map((r) => r.v)}::int[], ${feed.map((r) => r.w)}::bigint[]) AS d("day", "source", "reason", "position", "i", "v", "w")
        ON CONFLICT ("day", "source", "reason", "position") DO UPDATE SET "impressions" = "FeedStat"."impressions" + EXCLUDED."impressions",
          "views" = "FeedStat"."views" + EXCLUDED."views", "watchSeconds" = "FeedStat"."watchSeconds" + EXCLUDED."watchSeconds"`;
    }, { timeout: 60_000 });
  }
}

const isDay = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d);

/** Hash fields `<k1>|…|<kn>|<i|v|w>` → one row of counts per key. */
function group(hash: Record<string, string>, parts: number): Array<[string[], Counts]> {
  const out = new Map<string, Counts>();
  for (const [field, value] of Object.entries(hash)) {
    const bits = field.split('|');
    if (bits.length !== parts + 1) continue;
    const kind = bits[parts] as keyof Counts;
    if (kind !== 'i' && kind !== 'v' && kind !== 'w') continue;
    const key = bits.slice(0, parts).join('|');
    const c = out.get(key) ?? { i: 0, v: 0, w: 0 };
    c[kind] += Number(value) || 0;
    out.set(key, c);
  }
  return [...out].map(([k, c]) => [k.split('|'), c]);
}
