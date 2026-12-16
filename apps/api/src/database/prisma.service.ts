import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

const CHECK_MS = 10_000;

/**
 * The database client. `read` is for public browsing that can be a few seconds behind (feeds, search, a Space's
 * videos, Up next). With `DATABASE_READ_URL` set it goes to a read replica, so the primary keeps its CPU for
 * sign-ins, uploads, payments and everything a person just changed. Without it, `read` is the primary itself.
 *
 * The replica is checked every 10 seconds. When it does not answer, or is more than `DATABASE_READ_MAX_LAG_SECONDS`
 * (default 30) behind, `read` goes back to the primary until it recovers: a broken replica slows the site, it never
 * breaks it. Never read through `read` what the same person has just written (their likes, follows, balance).
 */
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('Database');
  private readonly replica: PrismaClient | null;
  /** Prisma returns a proxy from its constructor (models live on it); getters run on the bare object, so keep it. */
  private readonly primary: PrismaClient;
  private readonly maxLag = Number(process.env.DATABASE_READ_MAX_LAG_SECONDS || 30);
  private replicaState: { ok: boolean; lagSeconds: number | null; error?: string } = { ok: false, lagSeconds: null };
  private timer: NodeJS.Timeout | null = null;

  constructor() {
    super();
    this.primary = this;
    const url = process.env.DATABASE_READ_URL?.trim();
    this.replica = url ? new PrismaClient({ datasourceUrl: url }) : null;
  }

  /** The replica while it is healthy, else the primary. */
  get read(): PrismaClient { return this.replica && this.replicaState.ok ? this.replica : this.primary; }

  /** For health and Admin → System. */
  replicaStatus(): 'not configured' | { ok: boolean; lagSeconds: number | null; error?: string } {
    return this.replica ? { ...this.replicaState } : 'not configured';
  }

  async checkReplica(): Promise<void> {
    if (!this.replica) return;
    try {
      // Caught up (everything received is replayed) means no lag, even when the primary has been quiet for a while.
      const [row] = await this.replica.$queryRaw<{ standby: boolean; lag: number | null }[]>`
        SELECT pg_is_in_recovery() AS standby,
               CASE WHEN NOT pg_is_in_recovery() OR pg_last_wal_receive_lsn() = pg_last_wal_replay_lsn() THEN 0
                    ELSE EXTRACT(EPOCH FROM now() - pg_last_xact_replay_timestamp())::float8 END AS lag`;
      const lag = row?.lag ?? null;
      const ok = lag !== null && lag <= this.maxLag;
      if (ok !== this.replicaState.ok) this.log.warn(ok ? 'Read replica in use' : `Read replica ${lag} s behind: reading from the primary`);
      this.replicaState = { ok, lagSeconds: lag };
    } catch (e) {
      if (this.replicaState.ok) this.log.error(`Read replica unreachable, reading from the primary: ${(e as Error).message}`);
      this.replicaState = { ok: false, lagSeconds: null, error: 'unreachable' };
    }
  }

  async onModuleInit() {
    await this.$connect();
    if (!this.replica) return;
    await this.checkReplica();
    this.timer = setInterval(() => void this.checkReplica(), CHECK_MS);
    this.timer.unref();
  }

  async onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
    await this.$disconnect();
    if (this.replica) await this.replica.$disconnect();
  }
}
