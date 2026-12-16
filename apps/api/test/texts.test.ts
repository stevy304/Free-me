import request from 'supertest';
import { makeApp, resetDb, signIn, WEB } from './helpers';

// Administration → Words: administrators change single words of the interface per language; everyone reads them.
let ctx: Awaited<ReturnType<typeof makeApp>>;
beforeAll(async () => { ctx = await makeApp({ redis: false, adminEmails: ['admin@example.com'] }); });
beforeEach(async () => { await resetDb(ctx.prisma); await ctx.prisma.appSetting.deleteMany({ where: { key: { startsWith: 'texts:' } } }); ctx.mail.outbox.length = 0; await ctx.clearLimits(); });
afterAll(async () => { await ctx.app.close(); });

test('an administrator renames Moments in Kinyarwanda; everyone reads it; Reset puts the original back', async () => {
  const admin = await signIn(ctx.http, ctx.mail, 'admin@example.com');
  const viewer = await signIn(ctx.http, ctx.mail, 'viewer@example.com');

  expect((await request(ctx.http).get('/api/texts').expect(200)).body).toEqual({ texts: { en: {}, rw: {}, fr: {} } });
  await viewer.agent.put('/api/admin/texts').set('Origin', WEB).send({ changes: [{ lang: 'rw', key: 'nav.moments', value: 'Utuntu' }] }).expect(403);
  await request(ctx.http).get('/api/admin/texts').expect(401);

  await admin.agent.put('/api/admin/texts').set('Origin', WEB).send({ changes: [
    { lang: 'rw', key: 'nav.moments', value: '  Utuntu ' },
    { lang: 'rw', key: 'home.openMoments', value: 'Fungura Utuntu' },
    { lang: 'fr', key: 'nav.moments', value: 'Instants' },
  ] }).expect(200);
  const pub = await request(ctx.http).get('/api/texts').expect(200);
  expect(pub.headers['cache-control']).toBe('public, max-age=30');
  expect(pub.body.texts).toEqual({ en: {}, rw: { 'nav.moments': 'Utuntu', 'home.openMoments': 'Fungura Utuntu' }, fr: { 'nav.moments': 'Instants' } });

  // A second save merges: other words stay; an empty value resets one.
  await admin.agent.put('/api/admin/texts').set('Origin', WEB).send({ changes: [{ lang: 'rw', key: 'home.openMoments', value: '' }, { lang: 'rw', key: 'nav.following', value: 'Abo nkurikira' }] }).expect(200);
  expect((await request(ctx.http).get('/api/texts')).body.texts.rw).toEqual({ 'nav.moments': 'Utuntu', 'nav.following': 'Abo nkurikira' });

  // Bad input is refused.
  await admin.agent.put('/api/admin/texts').set('Origin', WEB).send({ changes: [{ lang: 'de', key: 'nav.moments', value: 'x' }] }).expect(400);
  await admin.agent.put('/api/admin/texts').set('Origin', WEB).send({ changes: [{ lang: 'rw', key: 'bad key!', value: 'x' }] }).expect(400);
  await admin.agent.put('/api/admin/texts').set('Origin', WEB).send({ changes: [] }).expect(400);

  // Recorded in the audit log.
  const audit = await ctx.prisma.auditLog.findMany({ where: { action: 'TEXTS_CHANGED' } });
  expect(audit).toHaveLength(2);
});
