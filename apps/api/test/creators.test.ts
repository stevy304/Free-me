import { makeApp, resetDb, signIn, WEB } from './helpers';
import { authChanged } from '../src/auth/session-cache';

let ctx: Awaited<ReturnType<typeof makeApp>>;
beforeAll(async () => { ctx = await makeApp({ adminEmails: ['boss@example.com'], env: { CREATOR_APPROVAL: 'on' } }); });
beforeEach(async () => { await resetDb(ctx.prisma); ctx.mail.outbox.length = 0; await ctx.clearLimits(); });
afterAll(async () => { await ctx.app.close(); });

const roles = async (agent: any) => (await agent.get('/api/me')).body.user.roles as string[];
const about = 'I film cooking lessons in Kinyarwanda every week.';

describe('creator access with approval on', () => {
  test('a Space that is not an approved creator can still use Ad Studio: its ad videos, never its other videos', async () => {
    const { agent } = await signIn(ctx.http, ctx.mail, 'shop@example.com');
    await agent.post('/api/channels').set('Origin', WEB).send({ handle: 'shop', name: 'Shop' }).expect(201);
    expect(await roles(agent)).toEqual(['VIEWER']);

    await agent.get('/api/hub/videos?ads=true').expect(200);
    const ad = (await agent.post('/api/uploads').set('Origin', WEB).send({ fileName: 'sale.mp4', sizeBytes: 1000, ad: true }).expect(201)).body;
    await agent.get(`/api/uploads/${ad.videoId}`).expect(200);
    await agent.patch(`/api/hub/videos/${ad.videoId}`).set('Origin', WEB).send({ title: 'Sale' }).expect(200);

    // Longer videos and the rest of Creator Hub stay for creators (its list shows only what the Space has).
    await agent.get('/api/hub/videos').expect(200);
    expect((await agent.post('/api/uploads').set('Origin', WEB).send({ fileName: 'vlog.mp4', sizeBytes: 1000 }).expect(403)).body.message).toMatch(/Moments .* are free/);
    const own = await ctx.prisma.video.create({ data: { channel: { connect: { handle: 'shop' } }, title: 'Vlog', status: 'READY', visibility: 'PRIVATE' } });
    await agent.get(`/api/hub/videos/${own.id}`).expect(403);

    await agent.delete(`/api/hub/videos/${ad.videoId}`).set('Origin', WEB).expect((r) => expect(r.status).toBeLessThan(300));
  });

  test('creating a Space and posting Moments are free; longer videos need an invitation, an approval or an upgrade', async () => {
    const { agent } = await signIn(ctx.http, ctx.mail, 'dancer@example.com');
    await agent.post('/api/channels').set('Origin', WEB).send({ handle: 'dancer', name: 'Dancer' }).expect(201);
    expect(await roles(agent)).toEqual(['VIEWER']);

    // A Moment: no approval, no plan, and it uses none of the free uploads.
    const m = (await agent.post('/api/uploads').set('Origin', WEB).send({ fileName: 'dance.mp4', sizeBytes: 1000, moment: true }).expect(201)).body;
    expect(await ctx.prisma.video.findUnique({ where: { id: m.videoId }, select: { isShort: true, isAd: true } })).toEqual({ isShort: true, isAd: false });
    expect((await ctx.prisma.channel.findUniqueOrThrow({ where: { handle: 'dancer' } })).uploadCount).toBe(0);
    await agent.get(`/api/uploads/${m.videoId}`).expect(200);
    await agent.patch(`/api/hub/videos/${m.videoId}`).set('Origin', WEB).send({ title: 'Kigali steps' }).expect(200);

    // A longer video: refused, until an upgrade (Creator pass) counts as the creator role.
    await agent.post('/api/uploads').set('Origin', WEB).send({ fileName: 'film.mp4', sizeBytes: 1000 }).expect(403);
    const dancer = await ctx.prisma.user.update({ where: { email: 'dancer@example.com' }, data: { creatorPassUntil: new Date(Date.now() + 365 * 86_400_000) } });
    authChanged(dancer.id);
    expect((await agent.get('/api/creators/application').expect(200)).body.canUpload).toBe(true);
    await agent.post('/api/uploads').set('Origin', WEB).send({ fileName: 'film.mp4', sizeBytes: 1000 }).expect(201);
  });

  test('an administrator may do everything, creator work included, without being approved as a creator', async () => {
    const admin = await signIn(ctx.http, ctx.mail, 'boss@example.com');
    await admin.agent.post('/api/channels').set('Origin', WEB).send({ handle: 'boss', name: 'Boss' }).expect(201);
    expect(await roles(admin.agent)).not.toContain('CREATOR');
    expect((await admin.agent.get('/api/creators/application').expect(200)).body.canUpload).toBe(true);
    await admin.agent.get('/api/hub/videos').expect(200);
    await admin.agent.post('/api/uploads').set('Origin', WEB).send({ fileName: 'a.mp4', sizeBytes: 1000 }).expect(201);
    await admin.agent.get('/api/moderation/reports').expect(200);
    await admin.agent.get('/api/hub/notices').expect(200);
  });

  test('a Space alone does not allow uploading; an approved application does', async () => {
    const admin = await signIn(ctx.http, ctx.mail, 'boss@example.com');
    const { agent } = await signIn(ctx.http, ctx.mail, 'chef@example.com');
    await agent.post('/api/channels').set('Origin', WEB).send({ handle: 'chef.rw', name: 'Chef' }).expect(201);
    expect(await roles(agent)).toEqual(['VIEWER']);
    await agent.post('/api/uploads').set('Origin', WEB).send({ fileName: 'a.mp4', sizeBytes: 1000 }).expect(403);

    const state = await agent.get('/api/creators/application').expect(200);
    expect(state.body).toMatchObject({ approvalRequired: true, canUpload: false, application: null });
    await agent.post('/api/creators/application').set('Origin', WEB).send({ about: 'short' }).expect(400);
    await agent.post('/api/creators/application').set('Origin', WEB).send({ about, country: 'XX' }).expect(400);
    const sent = await agent.post('/api/creators/application').set('Origin', WEB).send({ about, country: 'rw' }).expect(201);
    expect(sent.body.application).toMatchObject({ status: 'PENDING', country: 'RW' });
    await agent.post('/api/creators/application').set('Origin', WEB).send({ about }).expect(409);

    // Only administrators see and review the queue.
    await agent.get('/api/admin/creators/applications').expect(403);
    const queue = await admin.agent.get('/api/admin/creators/applications').expect(200);
    expect(queue.body.applications).toHaveLength(1);
    expect(queue.body.applications[0].user.email).toBe('chef@example.com');
    const id = queue.body.applications[0].id;
    await admin.agent.post(`/api/admin/creators/applications/${id}/review`).set('Origin', WEB).send({ decision: 'REJECTED' }).expect(400); // a reason is required
    await admin.agent.post(`/api/admin/creators/applications/${id}/review`).set('Origin', WEB).send({ decision: 'APPROVED' }).expect(200);
    await admin.agent.post(`/api/admin/creators/applications/${id}/review`).set('Origin', WEB).send({ decision: 'APPROVED' }).expect(409);

    expect(await roles(agent)).toEqual(['VIEWER', 'CREATOR']);
    expect((await agent.get('/api/creators/application')).body).toMatchObject({ canUpload: true, application: { status: 'APPROVED' } });
    await agent.post('/api/uploads').set('Origin', WEB).send({ fileName: 'a.mp4', sizeBytes: 1000 }).expect(201);
  });

  test('a rejected application shows the reason and can be sent again', async () => {
    const admin = await signIn(ctx.http, ctx.mail, 'boss@example.com');
    const { agent } = await signIn(ctx.http, ctx.mail, 'newbie@example.com');
    await agent.post('/api/creators/application').set('Origin', WEB).send({ about }).expect(201);
    const id = (await admin.agent.get('/api/admin/creators/applications')).body.applications[0].id;
    await admin.agent.post(`/api/admin/creators/applications/${id}/review`).set('Origin', WEB).send({ decision: 'REJECTED', note: 'Please add a link to your work.' }).expect(200);
    expect((await agent.get('/api/creators/application')).body.application).toMatchObject({ status: 'REJECTED', reviewNote: 'Please add a link to your work.' });
    expect(await roles(agent)).toEqual(['VIEWER']);
    await agent.post('/api/creators/application').set('Origin', WEB).send({ about, links: 'https://example.com/me' }).expect(201);
    expect((await agent.get('/api/creators/application')).body.application.status).toBe('PENDING');
  });

  test('an invitation code works once, only for its address, and not after it expires', async () => {
    const admin = await signIn(ctx.http, ctx.mail, 'boss@example.com');
    const forAna = (await admin.agent.post('/api/admin/creators/invites').set('Origin', WEB).send({ email: 'Ana@example.com', note: 'Ana, dancer' }).expect(201)).body;
    expect(forAna.code).toMatch(/^FM-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    const listed = (await admin.agent.get('/api/admin/creators/invites').expect(200)).body.invites;
    expect(JSON.stringify(listed)).not.toContain(forAna.code); // only a hash is kept

    const bob = await signIn(ctx.http, ctx.mail, 'bob@example.com');
    await bob.agent.post('/api/creators/redeem').set('Origin', WEB).send({ code: forAna.code }).expect(400); // someone else's code
    await bob.agent.post('/api/creators/redeem').set('Origin', WEB).send({ code: 'FM-AAAA-BBBB-CCCC' }).expect(400);

    const ana = await signIn(ctx.http, ctx.mail, 'ana@example.com');
    await ana.agent.post('/api/creators/redeem').set('Origin', WEB).send({ code: forAna.code.toLowerCase() }).expect(200);
    expect(await roles(ana.agent)).toEqual(['VIEWER', 'CREATOR']);
    await ana.agent.post('/api/creators/redeem').set('Origin', WEB).send({ code: forAna.code }).expect(400); // used

    const open = (await admin.agent.post('/api/admin/creators/invites').set('Origin', WEB).send({}).expect(201)).body;
    await ctx.prisma.creatorInvite.update({ where: { id: open.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    await bob.agent.post('/api/creators/redeem').set('Origin', WEB).send({ code: open.code }).expect(400); // expired

    const fresh = (await admin.agent.post('/api/admin/creators/invites').set('Origin', WEB).send({}).expect(201)).body;
    await Promise.all([
      bob.agent.post('/api/creators/redeem').set('Origin', WEB).send({ code: fresh.code }),
      (await signIn(ctx.http, ctx.mail, 'cleo@example.com')).agent.post('/api/creators/redeem').set('Origin', WEB).send({ code: fresh.code }),
    ]);
    const winners = await ctx.prisma.user.count({ where: { email: { in: ['bob@example.com', 'cleo@example.com'] }, roles: { has: 'CREATOR' } } });
    expect(winners).toBe(1); // one code, one creator, even when two try at once
  });

  test('administrators can take uploading away again', async () => {
    const admin = await signIn(ctx.http, ctx.mail, 'boss@example.com');
    const ana = await signIn(ctx.http, ctx.mail, 'ana@example.com');
    const code = (await admin.agent.post('/api/admin/creators/invites').set('Origin', WEB).send({}).expect(201)).body.code;
    await ana.agent.post('/api/creators/redeem').set('Origin', WEB).send({ code }).expect(200);
    await ana.agent.post('/api/channels').set('Origin', WEB).send({ handle: 'ana.dance', name: 'Ana' }).expect(201);
    const user = await ctx.prisma.user.findUniqueOrThrow({ where: { email: 'ana@example.com' } });
    await admin.agent.patch(`/api/admin/users/${user.id}/roles`).set('Origin', WEB).send({ roles: ['VIEWER'] }).expect(200);
    expect(await roles(ana.agent)).toEqual(['VIEWER']);
  });
});

describe('creator access with approval off', () => {
  test('making a Space makes a creator, as before', async () => {
    const off = await makeApp({ env: { CREATOR_APPROVAL: 'off' } });
    try {
      await resetDb(off.prisma);
      const { agent } = await signIn(off.http, off.mail, 'free@example.com');
      await agent.post('/api/channels').set('Origin', WEB).send({ handle: 'free.one', name: 'Free' }).expect(201);
      expect((await agent.get('/api/me')).body.user.roles).toEqual(['VIEWER', 'CREATOR']);
    } finally { await off.app.close(); }
  });
});
