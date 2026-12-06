import { PrismaClient } from '@prisma/client';
import { existsSync } from 'node:fs';

/**
 * Gives an account ad credit: US dollars it can spend on its own ads in Ad Studio ("Pay with ad credit") instead of
 * paying by card or mobile money. It is Getplay's own money: ads paid with it run, are counted and share revenue with
 * creators exactly like paid ads. A negative amount takes unspent credit back. Recorded in the audit log.
 *   npm run grant-ad-credit -- --handle freeme --usd 100
 *   npm run grant-ad-credit -- --email someone@example.com --usd 25 --note "Launch partner"
 * The same is in the API for administrators: POST /api/admin/billing/ad-credit.
 */
function option(name: string) { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1]?.trim() : undefined; }

async function main() {
  const email = option('email')?.toLowerCase();
  const handle = option('handle')?.toLowerCase().replace(/^@/, '');
  const usd = Number(option('usd'));
  const cents = Math.round(usd * 100);
  if ((!email && !handle) || !Number.isFinite(usd) || !cents || Math.abs(cents) > 1_000_000) {
    console.error('Usage: npm run grant-ad-credit -- (--handle freeme | --email someone@example.com) --usd 100 [--note "why"]   (at most $10,000 at a time; negative takes credit back)');
    process.exit(1);
  }
  if (!process.env.DATABASE_URL && existsSync('.env')) process.loadEnvFile('.env');
  const prisma = new PrismaClient();
  const user = email
    ? await prisma.user.findUnique({ where: { email }, include: { channel: true, profile: true } })
    : (await prisma.channel.findUnique({ where: { handle: handle! }, include: { user: { include: { channel: true, profile: true } } } }))?.user;
  if (!user) { console.error(email ? `No account uses ${email}: sign in with it once first.` : `No Space has the handle @${handle}.`); process.exit(1); }

  const adv = await prisma.$transaction(async (tx) => {
    const a = await tx.advertiser.upsert({
      where: { userId: user.id }, update: {},
      create: { userId: user.id, businessName: user.channel?.name ?? user.profile?.displayName ?? user.email.split('@')[0], country: user.profile?.country ?? 'RW', businessType: 'business', currency: 'USD' },
    });
    if (a.currency !== 'USD') throw new Error('This advertiser account uses another currency.');
    const changed = await tx.advertiser.updateMany({ where: { id: a.id, ...(cents < 0 ? { creditBalanceCents: { gte: BigInt(-cents) } } : {}) }, data: { creditBalanceCents: { increment: BigInt(cents) } } });
    if (!changed.count) throw new Error(`Only $${(Number(a.creditBalanceCents) / 100).toFixed(2)} of ad credit is left to take back.`);
    if (!user.roles.includes('ADVERTISER')) await tx.user.update({ where: { id: user.id }, data: { roles: { set: [...user.roles, 'ADVERTISER'] } } });
    await tx.auditLog.create({ data: { userId: null, action: cents > 0 ? 'AD_CREDIT_GRANTED' : 'AD_CREDIT_REMOVED', entityType: 'User', entityId: user.id,
      detailsJson: JSON.stringify({ usdCents: cents, by: 'grant-ad-credit (server command line)', note: option('note') ?? null }) } });
    return tx.advertiser.findUniqueOrThrow({ where: { id: a.id } });
  });
  const who = user.channel ? `@${user.channel.handle}` : user.email;
  console.log(`${who}: ${cents > 0 ? 'added' : 'took back'} $${(Math.abs(cents) / 100).toFixed(2)} of ad credit. Balance: $${(Number(adv.creditBalanceCents) / 100).toFixed(2)}.`);
  console.log('Spend it in Ad Studio: create an ad, then "Pay with ad credit". It runs once approved in Administration (ad reviews).');
  await prisma.$disconnect();
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
