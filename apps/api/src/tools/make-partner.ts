import { PrismaClient, type Role } from '@prisma/client';
import { handleProblem, normalizeHandle } from '@getplay/shared';
import { existsSync } from 'node:fs';

/**
 * Makes an account an official partner and gives it its Space, with the verified badge. A partner Space has no upload
 * limits (no monthly number, no file size or storage cap, no daily cap), gets every quality as soon as a video is
 * processed (no waiting for views before HD), and has Live Studio, 1080p live and audio podcast live.
 * The account is created if that address never signed in.
 *   npm run make-partner -- owner@example.com
 *   npm run make-partner -- owner@example.com --space "Agasobanuye Kacu" --handle agasobanuyekacu
 * Administrators can also switch the Partner role on or off in Administration → Users.
 */
function option(name: string) { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1]?.trim() : undefined; }

async function main() {
  const email = process.argv[2]?.trim().toLowerCase();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { console.error('Usage: npm run make-partner -- owner@example.com [--space "Agasobanuye Kacu" --handle agasobanuyekacu]'); process.exit(1); }
  const space = option('space') ?? 'Agasobanuye Kacu';
  const h = normalizeHandle(option('handle') ?? 'agasobanuyekacu');
  const problem = handleProblem(h, { partner: true });
  if (problem) { console.error(`Handle: ${problem}`); process.exit(1); }
  if (!process.env.DATABASE_URL && existsSync('.env')) process.loadEnvFile('.env');
  const prisma = new PrismaClient();
  const partner: Role[] = ['VIEWER', 'CREATOR', 'PARTNER'];
  const existing = await prisma.user.findUnique({ where: { email } });
  const user = existing
    ? await prisma.user.update({ where: { email }, data: { status: 'ACTIVE', roles: { set: [...new Set([...existing.roles, ...partner])] } } })
    : await prisma.user.create({ data: { email, roles: partner, profile: { create: { displayName: space } } } });
  const taken = await prisma.channel.findUnique({ where: { handle: h } });
  if (taken && taken.userId !== user.id) { console.error(`The handle @${h} belongs to another account. Choose another with --handle.`); process.exit(1); }
  const mine = await prisma.channel.findUnique({ where: { userId: user.id } });
  const data = { name: space, handle: h, isVerified: true, verificationSource: 'ADMIN' };
  if (mine) await prisma.channel.update({ where: { id: mine.id }, data });
  else await prisma.channel.create({ data: { userId: user.id, ...data } });
  console.log(`${email} is now a partner, with the Space "${space}" (@${h}) and the verified badge${existing ? '' : ' (account created: sign in with this address to use it)'}.`);
  console.log('No upload limits; every quality at once; Live Studio with 1080p and audio podcast live.');
  await prisma.$disconnect();
}

main().catch((e) => { console.error(e); process.exit(1); });
