/**
 * The ranking step of "For you" (see ALGORITHM.md): pure functions, no I/O, so every rule can be tested on its own.
 *
 * 1. Candidates come from several sources (related to what you watched, Spaces you follow, your topics, trending,
 *    new uploads, the best of the catalogue), a few hundred at most.
 * 2. `score` gives each one a number from what is known about the video (quality, freshness, momentum) and about
 *    you (taste profile), and remembers which part counted most: that becomes the reason shown on the card.
 * 3. `arrange` orders them, keeping a mix (Spaces and topics do not repeat back to back) and keeping places for
 *    new creators, so a Space with no audience yet can still be found.
 *
 * A fair first chance: every new video (under 7 days) is put in front of a test audience of TEST_AUDIENCE people
 * through those reserved places, whoever made it. After that, how much of it people watched decides: a video the
 * test audience watched well is shown to many more (`proven`); one they skipped goes on like any other.
 */
export const TEST_AUDIENCE = 150;
/** Still in its first-chance test: new and not yet seen by its test audience. */
export const inTest = (c: Pick<Features, 'publishedAt' | 'impressions'>, now: number) => now - c.publishedAt < 7 * DAY_MS && (c.impressions ?? 0) < TEST_AUDIENCE;
/** 0..1: how well a video that finished its test (under 14 days) did; 0 for one people mostly skipped. */
export const proven = (c: Pick<Features, 'publishedAt' | 'impressions' | 'quality'>, now: number) =>
  now - c.publishedAt < 14 * DAY_MS && (c.impressions ?? 0) >= TEST_AUDIENCE ? Math.max(0, Math.min(1, (c.quality - 0.45) / 0.35)) : 0;
const DAY_MS = 86_400_000;

/** What is known about a video, from the feature store (recommend/signals.ts). */
export interface Features {
  id: string; channelId: string; categoryId: string | null; tagIds: string[]; language: string | null; country: string | null;
  publishedAt: number; durationSeconds: number; isShort: boolean;
  /** 0..1: how much of it people watch and how they react (signals.ts). */
  quality: number;
  /** Views in the last two days, and in total. */
  recentViews: number; views: number;
  /** Times its card was seen on screen in the last 14 days (media/sources.ts); unknown counts as none. */
  impressions?: number;
}

/** What is known about the viewer (recommend/profile.ts). Weights are 0..1, 1 being the strongest. */
export interface Taste {
  topics: Record<string, number>; channels: Record<string, number>; tags: Record<string, number>;
  /** Picked topics and followed Spaces (always used, even with personalisation off). */
  picked: string[]; follows: string[];
  /** Spaces and topics the viewer said "Not for me" to. */
  avoidChannels: Record<string, number>; avoidTopics: Record<string, number>;
  /** Videos never to show again ("Not for me"), finished, and started but not finished. */
  hidden: string[]; finished: string[]; started: string[];
  /** Recently watched videos, newest first: their related videos are candidates. */
  seeds: string[];
  language: string | null; country: string | null;
}

export type Source = 'related' | 'following' | 'topic' | 'trending' | 'fresh' | 'quality';
export interface Candidate extends Features {
  sources: Set<Source>;
  /** 0..1: how strongly it is related to something the viewer watched, and to which video. */
  related: number; relatedTo: string | null;
}

export type Reason =
  | { kind: 'related'; videoId: string }
  | { kind: 'following' }
  | { kind: 'topic'; categoryId: string }
  | { kind: 'trending' }
  | { kind: 'new' }
  | { kind: 'popular' };

export interface Scored extends Candidate { score: number; reason: Reason; x?: number[] }

const DAY = 86_400_000;
/** The hand-set weights: the starting point, and the fallback. The nightly tuner (tune.ts) learns new ones from what people watched. */
export const W = {
  related: 3.0, following: 1.6, channel: 2.2, topic: 1.8, picked: 0.8, tags: 1.0, quality: 1.6, momentum: 0.7, fresh: 1.0,
  language: 0.4, country: 0.3, avoidChannel: 2.5, avoidTopic: 1.0, finished: 5, started: 1.5, seen: 0.8, proven: 1.5,
};
export type Weights = typeof W;
export type WeightKey = keyof Weights;
const HAND = W;
/** The order of the parts in a feature vector (what the tuner learns from). */
export const FEATURES = Object.keys(W) as WeightKey[];
/** Parts that lower a score: their weights are kept positive and subtracted. */
export const NEGATIVE: ReadonlySet<WeightKey> = new Set(['avoidChannel', 'avoidTopic', 'finished', 'started', 'seen']);

/** A number from 0 to 1 that only depends on the video and the hour: a little variety that stays put while paging. */
export function jitter(id: string, seed: number): number {
  let h = 2166136261 ^ seed;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return ((h >>> 0) % 10_000) / 10_000;
}

/**
 * One candidate's score and the reason it is shown. Every part is bounded, so no single signal (a huge view count, one
 * strong tag) can push everything else aside.
 */
/** The viewer's lists as sets, made once per ranking (scoring looks them up for every candidate). */
export interface TasteSets { follows: Set<string>; picked: Set<string>; finished: Set<string>; started: Set<string> }
export const tasteSets = (t: Taste): TasteSets => ({ follows: new Set(t.follows), picked: new Set(t.picked), finished: new Set(t.finished), started: new Set(t.started) });

export function score(c: Candidate, t: Taste, ctx: { now: number; seen?: Record<string, number>; seed?: number; sets?: TasteSets; weights?: Weights; features?: boolean }): Scored {
  // Plain numbers, no objects per part: this runs for every candidate of every feed (about a thousand each time).
  const sets = ctx.sets ?? tasteSets(t);
  const W = ctx.weights ?? HAND;
  const follows = sets.follows.has(c.channelId);
  // The parts before weighting (each 0–1, "seen" 0–3), in FEATURES order: what the tuner learns from.
  const xFollow = follows ? 1 : 0;
  const xChannel = t.channels[c.channelId] ?? 0;
  const xTopic = c.categoryId ? t.topics[c.categoryId] ?? 0 : 0;
  const xPicked = c.categoryId && sets.picked.has(c.categoryId) ? 1 : 0;
  let tagMatch = 0;
  for (const id of c.tagIds) tagMatch += t.tags[id] ?? 0;
  const xTags = Math.min(1, tagMatch / 2);
  // Momentum: views in the last two days, on a log scale (10 → 0.33, 1,000 → 1).
  const xMomentum = Math.min(1, Math.log10(1 + c.recentViews) / 3);
  const ageDays = Math.max(0, (ctx.now - c.publishedAt) / DAY);
  const xFresh = Math.exp(-ageDays / 7);
  const xLang = t.language && c.language === t.language ? 1 : 0;
  const xCountry = t.country && c.country === t.country ? 1 : 0;
  const xAvoidC = t.avoidChannels[c.channelId] ?? 0;
  const xAvoidT = c.categoryId ? t.avoidTopics[c.categoryId] ?? 0 : 0;
  const xFinished = sets.finished.has(c.id) ? 1 : 0;
  const xStarted = !xFinished && sets.started.has(c.id) ? 1 : 0; // already in "Continue watching"
  // Shown recently and not opened: a little lower each time, so the feed moves on.
  const xSeen = Math.min(3, ctx.seen?.[c.id] ?? 0);
  // Passed its first-chance test well: shown to many more people while it is new.
  const xProven = proven(c, ctx.now);

  const related = W.related * c.related;
  const channel = W.following * xFollow + W.channel * xChannel;
  const topic = W.topic * xTopic + W.picked * xPicked;
  const tags = W.tags * xTags;
  const quality = W.quality * c.quality;
  const momentum = W.momentum * xMomentum;
  const fresh = W.fresh * xFresh;
  const local = W.language * xLang + W.country * xCountry;
  const rising = W.proven * xProven;
  let s = related + channel + topic + tags + quality + momentum + fresh + local + rising;
  s -= W.avoidChannel * xAvoidC + W.avoidTopic * xAvoidT + W.finished * xFinished + W.started * xStarted + W.seen * xSeen;
  s += 0.3 * jitter(c.id, ctx.seed ?? 0);

  // The reason: the biggest personal part when it is strong enough, else what the video itself has going for it.
  const topicPart = topic + tags;
  let reason: Reason;
  const personal = Math.max(related, follows ? channel : 0, c.categoryId ? topicPart : 0);
  if (personal >= 0.8 && personal === related && c.relatedTo) reason = { kind: 'related', videoId: c.relatedTo };
  else if (personal >= 0.8 && follows && personal === channel) reason = { kind: 'following' };
  else if (personal >= 0.8 && c.categoryId && personal === topicPart) reason = { kind: 'topic', categoryId: c.categoryId };
  else {
    const best = Math.max(quality + local, momentum, rising, fresh, topicPart, related);
    reason = best === momentum || best === rising ? { kind: 'trending' } : best === fresh ? { kind: 'new' }
      : best === topicPart && c.categoryId ? { kind: 'topic', categoryId: c.categoryId }
      : best === related && c.relatedTo ? { kind: 'related', videoId: c.relatedTo } : { kind: 'popular' };
  }
  if (c.sources.has('fresh') && inTest(c, ctx.now) && reason.kind === 'popular') reason = { kind: 'new' };
  const out = c as Scored;
  out.score = s; out.reason = reason;
  if (ctx.features) out.x = [c.related, xFollow, xChannel, xTopic, xPicked, xTags, c.quality, xMomentum, xFresh, xLang, xCountry, xAvoidC, xAvoidT, xFinished, xStarted, xSeen, xProven];
  return out;
}

/**
 * The final order. Highest score first, with three rules:
 * - a Space appears at most once in any 4 cards in a row, a topic at most twice in any 5;
 * - every `exploreEvery`-th place goes to the best video still in its first-chance test (under 7 days, seen by fewer
 *   than TEST_AUDIENCE people) not placed yet, so every new creator gets seen and the platform learns whether people
 *   like them;
 * - videos never to show again are left out.
 */
export function arrange(scored: Scored[], t: Pick<Taste, 'hidden'>, opts: { limit: number; exploreEvery?: number; now: number }): Scored[] {
  const every = opts.exploreEvery ?? 6;
  const hidden = new Set(t.hidden);
  const rest = scored.filter((c) => !hidden.has(c.id)).sort((a, b) => b.score - a.score);
  const isNew = (c: Scored) => inTest(c, opts.now);
  const out: Scored[] = [];
  const fits = (c: Scored) => {
    if (out.slice(-3).some((o) => o.channelId === c.channelId)) return false;
    return !c.categoryId || out.slice(-4).filter((o) => o.categoryId === c.categoryId).length < 2;
  };
  while (out.length < opts.limit && rest.length) {
    const exploring = every > 0 && out.length % every === every - 1;
    let i = exploring ? rest.findIndex((c) => isNew(c) && fits(c)) : -1;
    if (i < 0) i = rest.findIndex(fits);
    if (i < 0) i = 0; // nothing fits the mix rules: take the best anyway rather than stop
    const [c] = rest.splice(i, 1);
    out.push(exploring && isNew(c) && c.reason.kind === 'popular' ? { ...c, reason: { kind: 'new' } } : c);
  }
  return out;
}
