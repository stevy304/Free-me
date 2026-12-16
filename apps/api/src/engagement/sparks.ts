import { Prisma, type PrismaClient, type User } from '@prisma/client';
import { allocatePool } from '@getplay/shared';
import type { AppConfig } from '../config/config';
import { EARNINGS_CURRENCY, hasPremiumAccess } from '../billing/billing';

/**
 * Sparks. Every account gets a number of Sparks each month (SPARKS_FREE_PER_MONTH, SPARKS_PREMIUM_PER_MONTH with
 * Premium). The Spark button spends one; more can be sent to a video, up to SPARKS_PER_CREATOR_MONTH to one Space in
 * a month. Unused Sparks do not carry over.
 *
 * Free Sparks have no price. They decide, with watch time and views, how the month's community pool is split between
 * creators: Getplay never owes more than the money that was recorded. A Spark counts for pay only when the account is
 * older than SPARKS_MIN_ACCOUNT_DAYS when it gives it, the giver watched at least SPARKS_MIN_WATCH_SECONDS of the
 * video, and it is not the creator's own video. Fake accounts, own Sparks and Sparks without watching earn nothing.
 */
export type SparksConfig = AppConfig['sparks'];
type Db = PrismaClient | Prisma.TransactionClient;

/** The first day (UTC) of the month `d` is in. */
export const monthOf = (d = new Date()) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
export const nextMonth = (m: Date) => new Date(Date.UTC(m.getUTCFullYear(), m.getUTCMonth() + 1, 1));

/** How many Sparks this account gets this month. */
export const allowanceFor = (u: Pick<User, 'premiumUntil' | 'roles'>, cfg: SparksConfig, now = new Date()) => (hasPremiumAccess(u, now) ? cfg.premium : cfg.free);

export interface SparkBalance { allowance: number; used: number; left: number; resetsAt: Date }

export async function sparkBalance(db: Db, user: Pick<User, 'id' | 'premiumUntil' | 'roles'>, cfg: SparksConfig, now = new Date()): Promise<SparkBalance> {
  const month = monthOf(now);
  const used = (await db.sparkGift.aggregate({ where: { userId: user.id, month }, _sum: { amount: true } }))._sum.amount ?? 0;
  const allowance = allowanceFor(user, cfg, now);
  return { allowance, used, left: Math.max(0, allowance - used), resetsAt: nextMonth(month) };
}

export interface GiveResult { given: number; left: number; toThisSpace: number; reason: 'ok' | 'own' | 'empty' | 'space-limit' }

/**
 * Gives up to `amount` Sparks to a video, in the caller's transaction. Fewer are given when the month's allowance or
 * the limit for this Space runs out (never an error: the answer says how many and why). The account's row is locked,
 * so two taps at once cannot spend the same Spark twice.
 */
export async function giveSparks(tx: Prisma.TransactionClient, user: Pick<User, 'id' | 'premiumUntil' | 'roles'>, video: { id: string; channelId: string; ownerId: string },
  amount: number, cfg: SparksConfig, opts: { fromLike?: boolean; now?: Date } = {}): Promise<GiveResult> {
  const now = opts.now ?? new Date();
  const month = monthOf(now);
  await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${user.id} FOR UPDATE`;
  const [all, here] = await Promise.all([
    tx.sparkGift.aggregate({ where: { userId: user.id, month }, _sum: { amount: true } }),
    tx.sparkGift.aggregate({ where: { userId: user.id, month, channelId: video.channelId }, _sum: { amount: true } }),
  ]);
  const used = all._sum.amount ?? 0;
  const usedHere = here._sum.amount ?? 0;
  const left = Math.max(0, allowanceFor(user, cfg, now) - used);
  if (video.ownerId === user.id) return { given: 0, left, toThisSpace: usedHere, reason: 'own' };
  const room = Math.max(0, cfg.perCreator - usedHere);
  const given = Math.max(0, Math.min(Math.floor(amount), left, room));
  if (!given) return { given: 0, left, toThisSpace: usedHere, reason: left ? 'space-limit' : 'empty' };
  await tx.sparkGift.create({ data: { userId: user.id, videoId: video.id, channelId: video.channelId, amount: given, fromLike: !!opts.fromLike, month, createdAt: now } });
  return { given, left: left - given, toThisSpace: usedHere + given, reason: 'ok' };
}

/** Takes back the Spark given with the Spark button this month (the button was pressed again). */
export async function takeBackLikeSpark(tx: Prisma.TransactionClient, userId: string, videoId: string, now = new Date()) {
  await tx.sparkGift.deleteMany({ where: { userId, videoId, fromLike: true, month: monthOf(now) } });
}

export interface PoolRow { channelId: string; watchSeconds: bigint; sparks: bigint; views: bigint }

/**
 * Splits a pool between Spaces: each gets weights.watch of the pool in proportion to its watch time, weights.sparks
 * by its valid Sparks and weights.views by its valid views (basis points, adding up to 10,000). A measure nobody has
 * (no Sparks at all that month, say) gives its weight to the others, so the whole pool is always shared.
 */
export function poolShares(pool: bigint, rows: PoolRow[], weights: SparksConfig['weights']): Record<string, bigint> {
  const measures = [['watchSeconds', weights.watch], ['sparks', weights.sparks], ['views', weights.views]] as const;
  const totals = measures.map(([k]) => rows.reduce((a, r) => a + r[k], 0n));
  const used = measures.map(([, w], i) => (totals[i] > 0n ? w : 0));
  const wSum = used.reduce((a, b) => a + b, 0);
  const SCALE = 1_000_000_000;
  const parts: Record<string, bigint> = {};
  for (const r of rows) {
    let share = 0;
    measures.forEach(([k], i) => { if (used[i]) share += (used[i] / wSum) * (Number(r[k]) / Number(totals[i])); });
    parts[r.channelId] = BigInt(Math.round(share * SCALE));
  }
  return allocatePool(wSum ? pool : 0n, parts);
}

/** Watch time, valid views and valid Sparks of every monetised Space in a month. */
export async function poolRows(db: Db, month: Date, cfg: SparksConfig): Promise<PoolRow[]> {
  const from = month.toISOString().slice(0, 10);
  const to = nextMonth(month).toISOString().slice(0, 10);
  const watched = await db.$queryRaw<Array<{ channelId: string; watch: bigint | null; views: bigint | null }>>`
    SELECT v."channelId", sum(s."watchSeconds")::bigint AS watch, sum(s."views")::bigint AS views
    FROM "VideoDailyStat" s JOIN "Video" v ON v.id = s."videoId"
    JOIN "CreatorEligibility" e ON e."channelId" = v."channelId" AND e."isEligible"
    WHERE s."day" >= ${from}::date AND s."day" < ${to}::date GROUP BY v."channelId"`;
  // Valid Sparks: from an account old enough when it gave them, that watched the video, not the creator's own;
  // and never more than SPARKS_PER_CREATOR_MONTH from one account to one Space.
  const sparks = await db.$queryRaw<Array<{ channelId: string; n: bigint | null }>>`
    SELECT x."channelId", sum(least(x.n, ${cfg.perCreator}))::bigint AS n FROM (
      SELECT g."channelId", g."userId", sum(g."amount")::bigint AS n FROM "SparkGift" g
      JOIN "User" u ON u.id = g."userId" AND u."status" = 'ACTIVE'
      JOIN "Channel" ch ON ch.id = g."channelId" AND ch."userId" <> g."userId"
      JOIN "CreatorEligibility" e ON e."channelId" = g."channelId" AND e."isEligible"
      WHERE g."month" = ${from}::date AND g."createdAt" >= u."createdAt" + make_interval(days => ${cfg.minAccountDays}::int)
        AND EXISTS (SELECT 1 FROM "WatchHistory" h WHERE h."userId" = g."userId" AND h."videoId" = g."videoId" AND (h."progressSeconds" >= ${cfg.minWatchSeconds} OR h."completed"))
      GROUP BY 1, 2) x GROUP BY 1`;
  const rows = new Map<string, PoolRow>();
  const row = (id: string) => { let r = rows.get(id); if (!r) rows.set(id, (r = { channelId: id, watchSeconds: 0n, sparks: 0n, views: 0n })); return r; };
  for (const w of watched) { const r = row(w.channelId); r.watchSeconds = w.watch ?? 0n; r.views = w.views ?? 0n; }
  for (const s of sparks) row(s.channelId).sparks = s.n ?? 0n;
  return [...rows.values()].filter((r) => r.watchSeconds > 0n || r.sparks > 0n || r.views > 0n);
}

export class PoolError extends Error {}

/**
 * Shares one month's money (e.g. AdSense earnings) with creators: COMMUNITY_POOL_CREATOR_PERCENT of it, split by
 * watch time, valid Sparks and valid views of that month. Each month and source is shared once. With `preview`
 * nothing is written. The month must be over.
 */
export async function shareCommunityPool(prisma: PrismaClient, cfg: SparksConfig, input: { month: Date; usdCents: number; source: string; note?: string | null; by: string; preview?: boolean }, now = new Date()) {
  const month = monthOf(input.month);
  if (nextMonth(month) > now) throw new PoolError('That month is not over yet: share it once it has ended.');
  if (!Number.isInteger(input.usdCents) || input.usdCents <= 0) throw new PoolError('Enter the amount received, in US cents.');
  const gross = BigInt(input.usdCents);
  const pool = (gross * BigInt(cfg.poolBps)) / 10_000n;
  const rows = await poolRows(prisma, month, cfg);
  const shares = poolShares(pool, rows, cfg.weights);
  const rule = `${cfg.poolBps} | ${cfg.weights.watch}/${cfg.weights.sparks}/${cfg.weights.views}`;
  const label = month.toISOString().slice(0, 7);
  const result = {
    month: label, source: input.source, grossCents: Number(gross), poolCents: Number(pool), rule,
    creators: rows.map((r) => ({ channelId: r.channelId, watchHours: Math.round(Number(r.watchSeconds) / 36) / 100, sparks: Number(r.sparks), views: Number(r.views), amountCents: Number(shares[r.channelId] ?? 0n) }))
      .sort((a, b) => b.amountCents - a.amountCents),
  };
  if (input.preview) return { ...result, saved: false };
  try {
    await prisma.$transaction(async (tx) => {
      const allocated = Object.values(shares).reduce((a, b) => a + b, 0n);
      await tx.communityPool.create({ data: { month, source: input.source, currency: EARNINGS_CURRENCY, grossCents: gross, poolCents: pool, allocatedCents: allocated, channels: rows.filter((r) => (shares[r.channelId] ?? 0n) > 0n).length, rule, note: input.note?.trim() || null, createdBy: input.by } });
      for (const r of rows) {
        const amount = shares[r.channelId] ?? 0n;
        if (amount <= 0n) continue;
        const bal = await tx.creatorBalance.upsert({
          where: { channelId: r.channelId }, create: { channelId: r.channelId, currency: EARNINGS_CURRENCY, confirmedBalanceCents: amount, lifetimeEarningsCents: amount },
          update: { confirmedBalanceCents: { increment: amount }, lifetimeEarningsCents: { increment: amount } },
        });
        const hours = Math.round(Number(r.watchSeconds) / 3600);
        await tx.revenueLedger.create({ data: {
          channelId: r.channelId, sourceType: 'COMMUNITY_POOL', referenceId: `${label}:${input.source}`, currency: EARNINGS_CURRENCY, grossAmountCents: amount, creatorShareCents: amount,
          platformShareCents: 0n, reinvestShareCents: 0n, splitBps: rule, balanceAfterCents: bal.confirmedBalanceCents,
          description: `Community pool for ${label} (${hours} ${hours === 1 ? 'hour' : 'hours'} watched, ${r.sparks} ${r.sparks === 1n ? 'Spark' : 'Sparks'}, ${r.views} ${r.views === 1n ? 'view' : 'views'})`,
        } });
      }
    });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new PoolError(`The ${input.source} money of ${label} was already shared.`);
    throw e;
  }
  return { ...result, saved: true };
}
