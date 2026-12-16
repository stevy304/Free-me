import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { makeApp, resetDb, signIn, WEB } from './helpers';
import { forgetSecrets } from '../src/settings/secrets';

/**
 * MTN MoMo and Airtel Money set up from Administration → Secrets only: stand-ins for MTN's sandbox and live hosts
 * and Airtel's UAT and live hosts, each under its own path on one local server.
 */
const SUB = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';
let server: Server;
let ctx: Awaited<ReturnType<typeof makeApp>>;
const made = new Map<string, string>(); // MTN sandbox API user → key
const momoPays = new Map<string, { body: any; status: string }>();
const airtelPays = new Map<string, { body: any; status: string }>();
const airtelAccepts = { sandbox: { id: 'airtel-client-1', secret: 'airtel-secret-1' } };

beforeAll(async () => {
  server = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      const send = (code: number, body?: object) => { res.writeHead(code, { 'content-type': 'application/json' }).end(body ? JSON.stringify(body) : undefined); };
      const url = req.url ?? '';
      // MTN live never accepts sandbox keys.
      if (url.startsWith('/mtn-live/')) return send(401, { message: 'Access denied' });
      if (url.startsWith('/mtn-sandbox/')) {
        const path = url.slice('/mtn-sandbox'.length);
        if (req.headers['ocp-apim-subscription-key'] !== SUB) return send(401);
        if (path === '/v1_0/apiuser' && req.method === 'POST') { made.set(String(req.headers['x-reference-id']), ''); return send(201); }
        const k = /^\/v1_0\/apiuser\/(.+)\/apikey$/.exec(path);
        if (k) { if (!made.has(k[1])) return send(404); made.set(k[1], 'f'.repeat(32)); return send(201, { apiKey: 'f'.repeat(32) }); }
        if (path === '/collection/token/') {
          const [u, key] = Buffer.from(String(req.headers.authorization).replace('Basic ', ''), 'base64').toString().split(':');
          return made.get(u) === key ? send(200, { access_token: 'momo-tok', expires_in: 3600 }) : send(401);
        }
        if (path === '/collection/v1_0/requesttopay' && req.method === 'POST') {
          if (req.headers.authorization !== 'Bearer momo-tok' || req.headers['x-target-environment'] !== 'sandbox') return send(401);
          momoPays.set(String(req.headers['x-reference-id']), { body: JSON.parse(raw), status: 'PENDING' });
          return send(202);
        }
        const s = /^\/collection\/v1_0\/requesttopay\/(.+)$/.exec(path);
        if (s) { const p = momoPays.get(s[1]); return p ? send(200, { status: p.status, amount: p.body.amount, currency: p.body.currency }) : send(404); }
        return send(404);
      }
      if (url.startsWith('/airtel-live/')) return send(401, { error: 'invalid_client' });
      if (url.startsWith('/airtel-uat/')) {
        const path = url.slice('/airtel-uat'.length);
        if (path === '/auth/oauth2/token') {
          const b = JSON.parse(raw);
          return b.client_id === airtelAccepts.sandbox.id && b.client_secret === airtelAccepts.sandbox.secret ? send(200, { access_token: 'airtel-tok', expires_in: '180', token_type: 'bearer' }) : send(401, { error: 'invalid_client' });
        }
        if (req.headers.authorization !== 'Bearer airtel-tok') return send(401);
        if (path === '/merchant/v1/payments/' && req.method === 'POST') {
          const b = JSON.parse(raw); airtelPays.set(b.transaction.id, { body: b, status: 'TIP' });
          return send(200, { data: { transaction: { id: b.transaction.id, status: 'Success.' } }, status: { success: true, message: 'SUCCESS' } });
        }
        const s = /^\/standard\/v1\/payments\/(.+)$/.exec(path);
        if (s) { const p = airtelPays.get(decodeURIComponent(s[1])); return p ? send(200, { data: { transaction: { id: s[1], status: p.status } }, status: { success: true } }) : send(404); }
      }
      send(404);
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  Object.assign(process.env, { MOMO_SANDBOX_URL: `${base}/mtn-sandbox`, MOMO_LIVE_URL: `${base}/mtn-live`, AIRTEL_SANDBOX_URL: `${base}/airtel-uat`, AIRTEL_LIVE_URL: `${base}/airtel-live` });
  ctx = await makeApp({ redis: false, adminEmails: ['admin@example.com'] });
});
beforeEach(async () => { await resetDb(ctx.prisma); forgetSecrets(); await ctx.clearLimits(); made.clear(); momoPays.clear(); airtelPays.clear(); });
afterAll(async () => {
  await ctx.app.close(); server.close();
  for (const k of ['MOMO_SANDBOX_URL', 'MOMO_LIVE_URL', 'AIRTEL_SANDBOX_URL', 'AIRTEL_LIVE_URL']) delete process.env[k];
});

const methods = async () => (await request(ctx.http).get('/api/billing/plans').expect(200)).body.methods as Array<{ name: string; currency: string }>;

test('Pasting the MTN subscription key and the Airtel keys in Secrets is all it takes: sandbox found, MTN user made, both ways to pay switched on', async () => {
  const admin = (await signIn(ctx.http, ctx.mail, 'admin@example.com')).agent;
  expect((await methods()).map((m) => m.name)).not.toContain('airtel_money');

  const saved = (await admin.put('/api/admin/secrets').set('Origin', WEB).send({ values: { MOMO_SUBSCRIPTION_KEY: SUB, AIRTEL_CLIENT_ID: 'airtel-client-1', AIRTEL_CLIENT_SECRET: 'airtel-secret-1' } }).expect(200)).body;
  expect(saved.mobileMoney.momo).toMatchObject({ ok: true, mode: 'sandbox', madeSandboxKeys: true });
  expect(saved.mobileMoney.airtel).toMatchObject({ ok: true, mode: 'sandbox' });
  // The sandbox API user and key Getplay made are saved too (never shown).
  const status = Object.fromEntries((saved.secrets as Array<{ name: string; set: boolean; source: string }>).map((s) => [s.name, s]));
  expect(status.MOMO_API_USER).toMatchObject({ set: true, source: 'app' });
  expect(status.MOMO_API_KEY).toMatchObject({ set: true, source: 'app' });
  expect(JSON.stringify(saved)).not.toContain(SUB);
  expect(made.size).toBe(1);

  expect(await methods()).toEqual(expect.arrayContaining([expect.objectContaining({ name: 'mtn_momo', currency: 'EUR' }), expect.objectContaining({ name: 'airtel_money', currency: 'RWF' })]));

  // Pay for Plus with each, end to end against the sandboxes.
  const viewer = (await signIn(ctx.http, ctx.mail, 'viewer@example.com')).agent;
  const byMtn = (await viewer.post('/api/billing/plans/plus').set('Origin', WEB).send({ method: 'mtn_momo', months: 1, phone: '+46733123454' }).expect(201)).body.payment;
  expect(byMtn).toMatchObject({ status: 'PENDING', currency: 'EUR' });
  expect([...momoPays.values()][0].body).toMatchObject({ currency: 'EUR', payer: { partyId: '46733123454' } });
  [...momoPays.values()][0].status = 'SUCCESSFUL';
  expect((await viewer.get(`/api/billing/payments/${byMtn.id}`).expect(200)).body.payment.status).toBe('SUCCEEDED');

  const byAirtel = (await viewer.post('/api/billing/plans/plus').set('Origin', WEB).send({ method: 'airtel_money', months: 1, phone: '0731 234 567' }).expect(201)).body.payment;
  expect(byAirtel).toMatchObject({ status: 'PENDING', currency: 'RWF' });
  const sent = [...airtelPays.values()][0].body;
  expect(sent).toMatchObject({ subscriber: { country: 'RW', currency: 'RWF', msisdn: '731234567' }, transaction: { currency: 'RWF' } });
  expect((await viewer.get(`/api/billing/payments/${byAirtel.id}`).expect(200)).body.payment.status).toBe('PENDING');
  [...airtelPays.values()][0].status = 'TS';
  expect((await viewer.get(`/api/billing/payments/${byAirtel.id}`).expect(200)).body.payment.status).toBe('SUCCEEDED');

  // The launch checklist sees both.
  const launch = (await admin.get('/api/admin/system/launch').expect(200)).body;
  expect(JSON.stringify(launch)).toMatch(/MTN MoMo \(sandbox\).*Airtel Money \(sandbox\)/);

  // Removing the subscription key switches MTN off and drops the sandbox user made from it.
  const removed = (await admin.put('/api/admin/secrets').set('Origin', WEB).send({ values: { MOMO_SUBSCRIPTION_KEY: '' } }).expect(200)).body;
  expect(removed.mobileMoney.momo).toBeUndefined();
  expect(removed.secrets.find((s: any) => s.name === 'MOMO_API_USER').set).toBe(false);
  expect((await methods()).map((m) => m.name)).not.toContain('mtn_momo');
  expect((await methods()).map((m) => m.name)).toContain('airtel_money');
});

test('Keys the operators refuse are reported, not switched on; only administrators may check', async () => {
  const someone = (await signIn(ctx.http, ctx.mail, 'someone@example.com')).agent;
  await someone.post('/api/admin/secrets/check-mobile-money').set('Origin', WEB).send({}).expect(403);

  const admin = (await signIn(ctx.http, ctx.mail, 'admin@example.com')).agent;
  expect((await admin.put('/api/admin/secrets').set('Origin', WEB).send({ values: { MOMO_SUBSCRIPTION_KEY: 'not-a-key' } }).expect(400)).body.message).toMatch(/does not look right/);
  const bad = (await admin.put('/api/admin/secrets').set('Origin', WEB).send({ values: { MOMO_SUBSCRIPTION_KEY: 'b'.repeat(32), AIRTEL_CLIENT_ID: 'airtel-client-1', AIRTEL_CLIENT_SECRET: 'wrong-secret' } }).expect(200)).body.mobileMoney;
  expect(bad.momo).toMatchObject({ ok: false, mode: null, message: expect.stringMatching(/did not accept this subscription key/) });
  expect(bad.airtel).toMatchObject({ ok: false, message: expect.stringMatching(/refused/) });
  expect((await methods()).map((m) => m.name)).not.toEqual(expect.arrayContaining(['airtel_money']));

  // Fixed on Airtel's side… then Check again.
  airtelAccepts.sandbox.secret = 'wrong-secret';
  const again = (await admin.post('/api/admin/secrets/check-mobile-money').set('Origin', WEB).send({}).expect(200)).body.mobileMoney;
  airtelAccepts.sandbox.secret = 'airtel-secret-1';
  expect(again.airtel).toMatchObject({ ok: true, mode: 'sandbox' });
  expect((await methods()).map((m) => m.name)).toContain('airtel_money');
});
