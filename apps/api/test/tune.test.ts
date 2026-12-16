import { makeApp, resetDb, signIn, WEB } from './helpers';
import { FEATURES, W } from '../src/recommend/rank';
import { GUARD, compare, decide, inTestArm, toWeights, trainLogistic } from '../src/recommend/tune';

// Self-tuning recommendations (recommend/tune.ts): learn weights from what people watched, test them on half the
// viewers, keep them only when they clearly win.

/** A small random generator with a seed, so the tests always see the same data. */
const rng = (seed: number) => () => { seed = (seed * 1664525 + 1013904223) % 2 ** 32; return seed / 2 ** 32; };
const vector = (r: () => number) => FEATURES.map((k) => (k === 'seen' ? Math.floor(r() * 4) : r() < 0.5 ? r() : 0));
const idx = (k: string) => FEATURES.indexOf(k as never);

describe('learning (pure)', () => {
  test('logistic regression finds which parts lead to watching and which lead away', () => {
    const r = rng(7);
    const X: number[][] = []; const y: number[] = [];
    for (let i = 0; i < 4000; i++) {
      const x = vector(r);
      const z = -1 + 3 * x[idx('related')] - 2 * x[idx('avoidChannel')];
      X.push(x); y.push(r() < 1 / (1 + Math.exp(-z)) ? 1 : 0);
    }
    const { beta } = trainLogistic(X, y);
    expect(beta[idx('related')]).toBeGreaterThan(2);
    expect(beta[idx('avoidChannel')]).toBeLessThan(-1);
    expect(Math.abs(beta[idx('country')])).toBeLessThan(0.5);
  });

  test('learned weights keep their signs, stay within the guard rails and move only halfway', () => {
    const beta = FEATURES.map((k) => (k === 'related' ? 100 : k === 'seen' ? 5 : 0.01));
    const varied = FEATURES.map((k) => k !== 'picked');
    const w = toWeights(beta, W, varied);
    expect(w.related).toBe((W.related + W.related * GUARD[1]) / 2); // capped at 3× the hand-set weight, then halfway
    expect(w.picked).toBe(W.picked); // never varied in the data: unchanged
    expect(w.seen).toBe((W.seen + W.seen * GUARD[0]) / 2); // a positive coefficient on a part that lowers scores is floored
    for (const k of FEATURES) expect(w[k]).toBeGreaterThan(0);
  });

  test('a test is decided only with enough cards and a clear difference', () => {
    const arm = (shown: number, rate: number) => ({ shown, watchedHalf: Math.round(shown * rate), opened: 0 });
    expect(decide(arm(500, 0.2), arm(500, 0.4), 10, 7).verdict).toBe('wait');
    expect(decide(arm(5000, 0.2), arm(5000, 0.24), 3, 7).verdict).toBe('wait'); // wins, but too early
    expect(decide(arm(5000, 0.2), arm(5000, 0.24), 8, 7).verdict).toBe('promote');
    expect(decide(arm(5000, 0.2), arm(5000, 0.16), 2, 7).verdict).toBe('retire'); // clearly worse: stopped early
    expect(decide(arm(5000, 0.2), arm(5000, 0.201), 22, 7)).toMatchObject({ verdict: 'retire', why: 'No clear difference.' });
    expect(compare(arm(1000, 0.1), arm(1000, 0.1)).z).toBe(0);
  });

  test('half of the viewers are in each group, and the groups change with every test', () => {
    const ids = Array.from({ length: 2000 }, (_, i) => `user-${i}`);
    const a = ids.filter((u) => inTestArm(u, 'test-a')).length;
    expect(a).toBeGreaterThan(900); expect(a).toBeLessThan(1100);
    expect(ids.filter((u) => inTestArm(u, 'test-a') !== inTestArm(u, 'test-b')).length).toBeGreaterThan(800);
  });
});

describe('self-tuning, end to end', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  beforeAll(async () => { ctx = await makeApp({ adminEmails: ['admin@example.com'], env: { REC_SAMPLE_PERCENT: '100', REC_TUNE_MIN_SAMPLES: '1000', REC_TEST_DAYS: '7' } }); });
  beforeEach(async () => { await resetDb(ctx.prisma); ctx.mail.outbox.length = 0; await ctx.clearLimits(); });
  afterAll(async () => { await ctx.app.close(); });

  test('"For you" records what sampled viewers were shown, with its parts', async () => {
    const maker = await signIn(ctx.http, ctx.mail, 'maker@example.com');
    const ch = (await maker.agent.post('/api/channels').set('Origin', WEB).send({ handle: 'maker', name: 'Maker' }).expect(201)).body.channel;
    for (let i = 0; i < 3; i++) await ctx.prisma.video.create({ data: { channelId: ch.id, title: `Video ${i}`, durationSeconds: 300, status: 'READY', visibility: 'PUBLIC', mediaLocation: 'PUBLIC', publishedAt: new Date(), safetyCheckedAt: new Date(), hlsMasterKey: 'hls/master.m3u8' } });
    const viewer = (await signIn(ctx.http, ctx.mail, 'viewer@example.com')).agent;
    const shown = (await viewer.get('/api/feed/for-you').expect(200)).body.videos.length;
    expect(shown).toBe(3);
    // Written after the page is sent.
    for (let i = 0; i < 50 && (await ctx.prisma.recSample.count()) < 3; i++) await new Promise((r) => setTimeout(r, 100));
    expect(await ctx.prisma.recSample.count()).toBe(3);
    const s = await ctx.prisma.recSample.findFirstOrThrow();
    expect(s).toMatchObject({ weightsId: null, opened: null });
    expect(s.x).toHaveLength(FEATURES.length);
  });

  test('learns from labelled cards, tests the new weights, promotes them when they win; an administrator can go back', async () => {
    const admin = (await signIn(ctx.http, ctx.mail, 'admin@example.com')).agent;
    const r = rng(3);
    const old = new Date(Date.now() - 10 * 86_400_000);
    // People watched cards related to what they watched before, and skipped Spaces they said "Not for me" to.
    await ctx.prisma.recSample.createMany({ data: Array.from({ length: 1500 }, (_, i) => {
      const x = vector(r);
      const half = r() < 1 / (1 + Math.exp(-(-1 + 3 * x[idx('related')] - 2 * x[idx('avoidChannel')])));
      return { userId: `u${i % 300}`, videoId: `v${i}`, position: 1 + (i % 24), x, shownAt: old, opened: half || r() < 0.2, watchedHalf: half };
    }) });
    expect((await admin.get('/api/admin/recommendations/tuning').expect(200)).body).toMatchObject({ samples: { labelled: 1500, needed: 1000 }, live: null, testing: null });

    const first = (await admin.post('/api/admin/recommendations/tuning/run').set('Origin', WEB).send({}).expect(200)).body;
    expect(first).toMatchObject({ learned: true });
    const testing = await ctx.prisma.recWeights.findFirstOrThrow({ where: { status: 'TESTING' } });
    const w = testing.weights as Record<string, number>;
    expect(w.related).toBeGreaterThan(W.related);

    // A week later: the new weights' half watched more.
    await ctx.prisma.recWeights.update({ where: { id: testing.id }, data: { startedAt: new Date(Date.now() - 8 * 86_400_000) } });
    const since = new Date(Date.now() - 4 * 86_400_000);
    const arm = (weightsId: string | null, rate: number, tag: string) => Array.from({ length: 2500 }, (_, i) => ({ userId: `${tag}${i % 400}`, videoId: `${tag}v${i}`, weightsId, position: 1, x: vector(r), shownAt: since, opened: true, watchedHalf: i < 2500 * rate }));
    await ctx.prisma.recSample.createMany({ data: [...arm(null, 0.2, 'l'), ...arm(testing.id, 0.26, 't')] });
    expect((await admin.post('/api/admin/recommendations/tuning/run').set('Origin', WEB).send({}).expect(200)).body).toMatchObject({ test: 'promote' });
    const view = (await admin.get('/api/admin/recommendations/tuning').expect(200)).body;
    expect(view).toMatchObject({ live: { id: testing.id, status: 'LIVE', result: { verdict: 'promote' } }, testing: null });

    expect((await admin.post('/api/admin/recommendations/tuning/reset').set('Origin', WEB).send({}).expect(200)).body).toEqual({ retired: 1 });
    expect((await admin.get('/api/admin/recommendations/tuning').expect(200)).body.live).toBeNull();
    const user = (await signIn(ctx.http, ctx.mail, 'someone@example.com')).agent;
    await user.get('/api/admin/recommendations/tuning').expect(403);
  });
});
