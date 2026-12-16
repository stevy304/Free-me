import { PrismaService } from '../src/database/prisma.service';

const primaryUrl = process.env.DATABASE_URL!;

async function withReplica(url: string | undefined, fn: (db: PrismaService) => Promise<void>) {
  const saved = process.env.DATABASE_READ_URL;
  if (url === undefined) delete process.env.DATABASE_READ_URL; else process.env.DATABASE_READ_URL = url;
  const db = new PrismaService();
  try { await db.onModuleInit(); await fn(db); } finally { await db.onModuleDestroy(); if (saved === undefined) delete process.env.DATABASE_READ_URL; else process.env.DATABASE_READ_URL = saved; }
}

// Identity is compared with a boolean: printing a Prisma client in a failure message never finishes.
describe('read replica', () => {
  it('reads from the primary when no replica is configured', async () => {
    await withReplica(undefined, async (db) => {
      expect(db.read === db).toBe(true);
      expect(db.replicaStatus()).toBe('not configured');
      expect(typeof (await db.read.video.count())).toBe('number'); // models are reachable through `read`
    });
  });

  it('uses a healthy replica for public reads', async () => {
    // The test database is not a standby, so it reports no lag: it stands in for a caught-up replica.
    await withReplica(primaryUrl, async (db) => {
      expect(db.read === db).toBe(false);
      expect(db.replicaStatus()).toEqual({ ok: true, lagSeconds: 0 });
      expect(typeof (await db.read.video.count())).toBe('number');
    });
  });

  it('falls back to the primary when the replica is unreachable', async () => {
    const dead = primaryUrl.replace(/@[^/]+\//, '@127.0.0.1:1/') + (primaryUrl.includes('?') ? '&' : '?') + 'connect_timeout=1';
    await withReplica(dead, async (db) => {
      expect(db.read === db).toBe(true);
      expect(db.replicaStatus()).toMatchObject({ ok: false, error: 'unreachable' });
      expect(typeof (await db.read.video.count())).toBe('number');
    });
  });
});
