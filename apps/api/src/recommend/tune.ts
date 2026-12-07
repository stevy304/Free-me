import { Prisma, type PrismaClient } from '@prisma/client';
import type { AppConfig } from '../config/config';
import { FEATURES, NEGATIVE, W, type Weights } from './rank';

/**
 * Self-tuning recommendations. Every night:
 *  1. label the "For you" cards shown to sampled viewers two or more days ago: opened? watched past half?
 *  2. with no test running and enough labelled cards, learn new weights (logistic regression on "watched past half"),
 *     kept inside guard rails and moved only halfway from the live ones, and start a test: half of the signed-in
 *     viewers get the new weights;
 *  3. with a test running, compare the two halves: promote the new weights when they clearly win (more cards watched
 *     past half, 95% confidence) after REC_TEST_DAYS, retire them early when they clearly lose, or after three times
 *     that without a clear result.
 * The safety rules of the feed (first-chance tests, variety, "Not for me", hidden videos) are in arrange() and never
 * learned. See ALGORITHM.md, "Self-tuning".
 */

export type TuningConfig = AppConfig['recTuning'];
const DAY = 86_400_000;
/** A test needs this many labelled cards in each half before it can be decided. */
export const MIN_PER_ARM = 2000;
/** Learned weights stay between these multiples of the hand-set ones. */
export const GUARD: [number, number] = [0.25, 3];

/** Stable 0–99 bucket for a string (FNV-1a). */
export function bucket(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0) % 100;
}
/** Whether this viewer's "For you" cards are recorded for learning. */
export const sampled = (userId: string, percent: number) => bucket(`sample:${userId}`) < percent;
/** Which half of a test this viewer is in: true for the new weights. Changes with every test, so it is never the same people. */
export const inTestArm = (userId: string, testId: string) => bucket(`${testId}:${userId}`) < 50;

// ---------- Learning (pure) ----------

/** Solves A·x = b (small, dense, symmetric positive definite) by Gaussian elimination with partial pivoting. */
function solve(A: number[][], b: number[]): number[] {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    const d = M[c][c] || 1e-12;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c] / d;
      if (f) for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((row, i) => row[n] / (row[i] || 1e-12));
}

/**
 * Logistic regression by Newton's method (IRLS) with a small L2 penalty: the chance a card is watched past half from
 * its parts. Returns one coefficient per feature (log-odds per unit) and the intercept.
 */
export function trainLogistic(X: number[][], y: number[], opts: { l2?: number; iterations?: number } = {}): { beta: number[]; bias: number } {
  const d = (X[0]?.length ?? 0) + 1;
  const l2 = opts.l2 ?? 1;
  let w = new Array(d).fill(0);
  for (let it = 0; it < (opts.iterations ?? 12); it++) {
    const g = new Array(d).fill(0);
    const H = Array.from({ length: d }, () => new Array(d).fill(0));
    for (let i = 0; i < X.length; i++) {
      const xi = [1, ...X[i]];
      let z = 0;
      for (let k = 0; k < d; k++) z += w[k] * xi[k];
      const p = 1 / (1 + Math.exp(-z));
      const r = p - y[i];
      const s = Math.max(p * (1 - p), 1e-9);
      for (let a = 0; a < d; a++) {
        g[a] += r * xi[a];
        if (!xi[a]) continue;
        for (let b = a; b < d; b++) H[a][b] += s * xi[a] * xi[b];
      }
    }
    for (let a = 0; a < d; a++) {
      for (let b = 0; b < a; b++) H[a][b] = H[b][a];
      if (a) { g[a] += l2 * w[a]; H[a][a] += l2; } else H[a][a] += 1e-6;
    }
    const step = solve(H, g);
    w = w.map((v, k) => v - step[k]);
    if (Math.max(...step.map(Math.abs)) < 1e-6) break;
  }
  return { bias: w[0], beta: w.slice(1) };
}

/**
 * Learned coefficients → feed weights: signs follow the feed (parts that lower a score keep positive weights that are
 * subtracted), the total is scaled to the hand-set total (so the small variety term and the mix rules keep their
 * effect), each weight stays within GUARD of its hand-set value, and the result moves only halfway from the live
 * weights. A part that never varied in the data keeps its live weight.
 */
export function toWeights(beta: number[], live: Weights, varied: boolean[]): Weights {
  const raw = FEATURES.map((k, i) => (varied[i] ? Math.max(0, NEGATIVE.has(k) ? -beta[i] : beta[i]) : null));
  const learnedSum = FEATURES.reduce((a, k, i) => a + (raw[i] !== null && !NEGATIVE.has(k) ? raw[i]! : 0), 0);
  const handSum = FEATURES.reduce((a, k, i) => a + (raw[i] !== null && !NEGATIVE.has(k) ? W[k] : 0), 0);
  const scale = learnedSum > 0 ? handSum / learnedSum : 1;
  const out = { ...live };
  FEATURES.forEach((k, i) => {
    if (raw[i] === null) return;
    const learned = Math.min(W[k] * GUARD[1], Math.max(W[k] * GUARD[0], raw[i]! * scale));
    out[k] = Math.round(((live[k] + learned) / 2) * 1000) / 1000;
  });
  return out;
}

/** The largest relative change between two weight sets. */
export const change = (a: Weights, b: Weights) => Math.max(...FEATURES.map((k) => Math.abs(a[k] - b[k]) / (a[k] || 1)));

export interface Arm { shown: number; watchedHalf: number; opened: number }
/** Two-proportion z-test on "watched past half" per card shown: new weights (b) against live ones (a). */
export function compare(a: Arm, b: Arm) {
  const ra = a.shown ? a.watchedHalf / a.shown : 0;
  const rb = b.shown ? b.watchedHalf / b.shown : 0;
  const pooled = a.shown + b.shown ? (a.watchedHalf + b.watchedHalf) / (a.shown + b.shown) : 0;
  const se = Math.sqrt(pooled * (1 - pooled) * (1 / Math.max(1, a.shown) + 1 / Math.max(1, b.shown)));
  return { liveRate: ra, testRate: rb, lift: ra ? (rb - ra) / ra : 0, z: se ? (rb - ra) / se : 0 };
}

/** promote, retire or keep waiting. */
export function decide(a: Arm, b: Arm, days: number, testDays: number): { verdict: 'promote' | 'retire' | 'wait'; why: string } & ReturnType<typeof compare> {
  const c = compare(a, b);
  if (a.shown < MIN_PER_ARM || b.shown < MIN_PER_ARM) return days >= testDays * 3 ? { verdict: 'retire', why: 'Not enough viewers to decide.', ...c } : { verdict: 'wait', why: 'Collecting cards.', ...c };
  if (c.z <= -1.96) return { verdict: 'retire', why: 'The new weights did worse.', ...c };
  if (days >= testDays && c.z >= 1.96 && c.lift > 0) return { verdict: 'promote', why: 'The new weights did better.', ...c };
  if (days >= testDays * 3) return { verdict: 'retire', why: 'No clear difference.', ...c };
  return { verdict: 'wait', why: 'No clear difference yet.', ...c };
}

// ---------- The weights in use (API) ----------

interface Active { live: { id: string; weights: Weights } | null; testing: { id: string; weights: Weights } | null; at: number }
let active: Active | null = null;
const asWeights = (j: Prisma.JsonValue): Weights => ({ ...W, ...(j as Partial<Weights>) });

/** The live and testing weights, read at most once a minute. */
export async function activeWeights(prisma: PrismaClient, now = Date.now()): Promise<Active> {
  if (active && now - active.at < 60_000) return active;
  const rows = await prisma.recWeights.findMany({ where: { status: { in: ['LIVE', 'TESTING'] } }, orderBy: { createdAt: 'desc' } }).catch(() => []);
  const live = rows.find((r) => r.status === 'LIVE');
  const testing = rows.find((r) => r.status === 'TESTING');
  active = { live: live ? { id: live.id, weights: asWeights(live.weights) } : null, testing: testing ? { id: testing.id, weights: asWeights(testing.weights) } : null, at: now };
  return active;
}
export const forgetWeights = () => { active = null; };

/** The weights for this viewer: the new ones for half the signed-in viewers during a test, else the live ones (or the hand-set ones). */
export async function weightsFor(prisma: PrismaClient, userId: string | null): Promise<{ id: string | null; weights: Weights }> {
  const a = await activeWeights(prisma);
  if (userId && a.testing && inTestArm(userId, a.testing.id)) return a.testing;
  return a.live ?? { id: null, weights: W };
}

// ---------- The nightly job (worker) ----------

export async function tune(prisma: PrismaClient, cfg: TuningConfig, now = new Date()) {
  if (!cfg.enabled) return { skipped: 'off' as const };
  // 1. Labels, two days after the card was shown; old samples are dropped.
  const labelled = await prisma.$executeRaw`
    UPDATE "RecSample" s SET
      "opened" = EXISTS (SELECT 1 FROM "WatchHistory" h WHERE h."userId" = s."userId" AND h."videoId" = s."videoId" AND h."lastWatchedAt" >= s."shownAt"),
      "watchedHalf" = EXISTS (SELECT 1 FROM "WatchHistory" h JOIN "Video" v ON v."id" = h."videoId" WHERE h."userId" = s."userId" AND h."videoId" = s."videoId"
        AND h."lastWatchedAt" >= s."shownAt" AND (h."completed" OR h."progressSeconds" >= v."durationSeconds" * 0.5))
    WHERE s."opened" IS NULL AND s."shownAt" < ${new Date(now.getTime() - 2 * DAY)}`;
  await prisma.recSample.deleteMany({ where: { shownAt: { lt: new Date(now.getTime() - 60 * DAY) } } });

  const rows = await prisma.recWeights.findMany({ where: { status: { in: ['LIVE', 'TESTING'] } }, orderBy: { createdAt: 'desc' } });
  const live = rows.find((r) => r.status === 'LIVE') ?? null;
  const testing = rows.find((r) => r.status === 'TESTING') ?? null;

  // 3. A test is running: decide it.
  if (testing) {
    const arms = await prisma.$queryRaw<Array<{ arm: string; shown: bigint; opened: bigint; half: bigint }>>`
      SELECT CASE WHEN "weightsId" = ${testing.id} THEN 'test' ELSE 'live' END AS arm, COUNT(*)::bigint AS shown,
        COUNT(*) FILTER (WHERE "opened")::bigint AS opened, COUNT(*) FILTER (WHERE "watchedHalf")::bigint AS half
      FROM "RecSample" WHERE "opened" IS NOT NULL AND "shownAt" >= ${testing.startedAt ?? testing.createdAt}
        AND ("weightsId" = ${testing.id} OR ${live ? Prisma.sql`"weightsId" = ${live.id}` : Prisma.sql`"weightsId" IS NULL`}) GROUP BY 1`;
    const arm = (k: string): Arm => { const r = arms.find((x) => x.arm === k); return { shown: Number(r?.shown ?? 0), opened: Number(r?.opened ?? 0), watchedHalf: Number(r?.half ?? 0) }; };
    const days = (now.getTime() - (testing.startedAt ?? testing.createdAt).getTime()) / DAY;
    const d = decide(arm('live'), arm('test'), days, cfg.testDays);
    const result = { live: arm('live'), test: arm('test'), ...d, days: Math.round(days * 10) / 10 } as unknown as Prisma.InputJsonValue;
    if (d.verdict === 'promote') {
      await prisma.$transaction([
        prisma.recWeights.updateMany({ where: { status: 'LIVE' }, data: { status: 'RETIRED', decidedAt: now } }),
        prisma.recWeights.update({ where: { id: testing.id }, data: { status: 'LIVE', decidedAt: now, result } }),
      ]);
    } else if (d.verdict === 'retire') await prisma.recWeights.update({ where: { id: testing.id }, data: { status: 'RETIRED', decidedAt: now, result } });
    else await prisma.recWeights.update({ where: { id: testing.id }, data: { result } });
    return { labelled, test: d.verdict, lift: d.lift, z: d.z };
  }

  // 2. No test: learn from the last 30 days, when there is enough.
  const data = await prisma.recSample.findMany({ where: { opened: { not: null }, shownAt: { gte: new Date(now.getTime() - 30 * DAY) } }, select: { x: true, watchedHalf: true }, orderBy: { shownAt: 'desc' }, take: 300_000 });
  const X = data.filter((r) => r.x.length === FEATURES.length);
  const positives = X.filter((r) => r.watchedHalf).length;
  if (X.length < cfg.minSamples || positives < 200) return { labelled, learned: false, samples: X.length, positives, needed: cfg.minSamples };
  const { beta } = trainLogistic(X.map((r) => r.x), X.map((r) => (r.watchedHalf ? 1 : 0)));
  const varied = FEATURES.map((_, i) => X.some((r) => r.x[i] !== X[0].x[i]));
  const liveW = live ? asWeights(live.weights) : W;
  const next = toWeights(beta, liveW, varied);
  if (change(liveW, next) < 0.05) return { labelled, learned: true, started: false, why: 'The learned weights are almost the same as the live ones.' };
  const created = await prisma.recWeights.create({ data: { status: 'TESTING', weights: next as unknown as Prisma.InputJsonValue, trainedOn: X.length, startedAt: now, note: `Learned from ${X.length} cards (${positives} watched past half).` } });
  return { labelled, learned: true, started: created.id };
}
