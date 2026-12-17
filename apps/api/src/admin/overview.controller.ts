import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { PrismaService } from '../database/prisma.service';
import { RequireAuth } from '../common/auth.guard';
import { monthOf } from '../engagement/sparks';
import { costMeter } from './costs.controller';

const DAY = 86_400_000;
const iso = (d: Date) => d.toISOString().slice(0, 10);
const n = (v: bigint | number | null | undefined) => Number(v ?? 0);

/**
 * The control center's first screen: the whole platform at a glance (people, content, watching, Sparks, money),
 * 30 days of trends, the work waiting for an administrator, and the Spaces doing best this month.
 */
@ApiTags('admin')
@Controller('admin/overview')
@RequireAuth('ADMIN')
export class OverviewController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @ApiOperation({ summary: 'Platform at a glance: key numbers with the previous week, 30-day trends, work waiting, top Spaces (administrators only)' })
  async overview() {
    const now = new Date();
    const ago = (days: number) => new Date(now.getTime() - days * DAY);
    const today = new Date(`${iso(now)}T00:00:00Z`);
    const start = new Date(today.getTime() - 29 * DAY);
    const month = monthOf(now);
    const p = this.prisma;
    const [
      users, new1, new7, newPrev7, active1, active7, active30, premium, spaces, monetised,
      ready, uploads1, uploads7, uploadsPrev7, watch, sparks, givers, income, owed, payouts, attention, series, top, costs,
    ] = await Promise.all([
      p.user.count(),
      p.user.count({ where: { createdAt: { gte: ago(1) } } }),
      p.user.count({ where: { createdAt: { gte: ago(7) } } }),
      p.user.count({ where: { createdAt: { gte: ago(14), lt: ago(7) } } }),
      p.user.count({ where: { lastLoginAt: { gte: ago(1) } } }),
      p.user.count({ where: { lastLoginAt: { gte: ago(7) } } }),
      p.user.count({ where: { lastLoginAt: { gte: ago(30) } } }),
      p.user.count({ where: { premiumUntil: { gt: now } } }),
      p.channel.count(),
      p.creatorEligibility.count({ where: { isEligible: true } }),
      p.video.count({ where: { status: 'READY', takenDownAt: null } }),
      p.video.count({ where: { createdAt: { gte: ago(1) } } }),
      p.video.count({ where: { createdAt: { gte: ago(7) } } }),
      p.video.count({ where: { createdAt: { gte: ago(14), lt: ago(7) } } }),
      p.$queryRaw<Array<{ views: bigint | null; watch: bigint | null; pviews: bigint | null; pwatch: bigint | null }>>`
        SELECT SUM(CASE WHEN "day" >= ${iso(ago(7))}::date THEN "views" END)::bigint AS views, SUM(CASE WHEN "day" >= ${iso(ago(7))}::date THEN "watchSeconds" END)::bigint AS watch,
               SUM(CASE WHEN "day" < ${iso(ago(7))}::date THEN "views" END)::bigint AS pviews, SUM(CASE WHEN "day" < ${iso(ago(7))}::date THEN "watchSeconds" END)::bigint AS pwatch
        FROM "VideoDailyStat" WHERE "day" >= ${iso(ago(14))}::date`,
      p.sparkGift.aggregate({ where: { month }, _sum: { amount: true } }),
      p.sparkGift.groupBy({ by: ['userId'], where: { month } }).then((r) => r.length),
      p.payment.aggregate({ where: { status: 'SUCCEEDED', paidAt: { gte: ago(30) }, provider: { not: 'credit' } }, _sum: { usdCents: true } }),
      p.creatorBalance.aggregate({ _sum: { confirmedBalanceCents: true } }),
      p.payout.aggregate({ where: { status: { in: ['REQUESTED', 'UNDER_REVIEW', 'APPROVED'] } }, _sum: { amountCents: true }, _count: true }),
      Promise.all([
        p.report.count({ where: { status: 'PENDING' } }),
        p.creatorApplication.count({ where: { status: 'PENDING' } }),
        p.businessVerification.count({ where: { status: 'PENDING' } }),
        p.campaign.count({ where: { status: 'PENDING_REVIEW' } }),
        p.video.count({ where: { status: 'FAILED', updatedAt: { gte: ago(1) } } }),
        p.video.count({ where: { status: 'PROCESSING', updatedAt: { lt: new Date(now.getTime() - 2 * 3_600_000) } } }),
      ]),
      p.$queryRaw<Array<{ day: Date; signups: bigint; uploads: bigint; views: bigint; watch: bigint; sparks: bigint }>>`
        SELECT d::date AS day,
          (SELECT COUNT(*) FROM "User" u WHERE u."createdAt" >= d AND u."createdAt" < d + interval '1 day')::bigint AS signups,
          (SELECT COUNT(*) FROM "Video" v WHERE v."createdAt" >= d AND v."createdAt" < d + interval '1 day')::bigint AS uploads,
          (SELECT COALESCE(SUM(s."views"), 0) FROM "VideoDailyStat" s WHERE s."day" = d::date)::bigint AS views,
          (SELECT COALESCE(SUM(s."watchSeconds"), 0) FROM "VideoDailyStat" s WHERE s."day" = d::date)::bigint AS watch,
          (SELECT COALESCE(SUM(g."amount"), 0) FROM "SparkGift" g WHERE g."createdAt" >= d AND g."createdAt" < d + interval '1 day')::bigint AS sparks
        FROM generate_series(${start}::timestamptz, ${today}::timestamptz, interval '1 day') d ORDER BY 1`,
      p.$queryRaw<Array<{ id: string; handle: string; name: string; followers: number; views: bigint; watch: bigint; sparks: bigint }>>`
        SELECT c.id, c.handle, c.name, c."subscriberCount" AS followers, COALESCE(w.views, 0)::bigint AS views, COALESCE(w.watch, 0)::bigint AS watch, COALESCE(g.n, 0)::bigint AS sparks
        FROM "Channel" c
        LEFT JOIN (SELECT v."channelId", SUM(s."views") AS views, SUM(s."watchSeconds") AS watch FROM "VideoDailyStat" s JOIN "Video" v ON v.id = s."videoId" WHERE s."day" >= ${iso(month)}::date GROUP BY 1) w ON w."channelId" = c.id
        LEFT JOIN (SELECT "channelId", SUM("amount") AS n FROM "SparkGift" WHERE "month" = ${iso(month)}::date GROUP BY 1) g ON g."channelId" = c.id
        WHERE COALESCE(w.views, 0) > 0 OR COALESCE(g.n, 0) > 0
        ORDER BY COALESCE(w.watch, 0) DESC, COALESCE(g.n, 0) DESC LIMIT 8`,
      costMeter(p, now),
    ]);
    const [reports, applications, businesses, campaigns, failed, stuck] = attention;
    const w = watch[0];
    return {
      at: now,
      people: { users, new24h: new1, new7d: new7, newPrev7d: newPrev7, active24h: active1, active7d: active7, active30d: active30, premium },
      creators: { spaces, monetised },
      content: { ready, uploads24h: uploads1, uploads7d: uploads7, uploadsPrev7d: uploadsPrev7 },
      watching: { views7d: n(w?.views), viewsPrev7d: n(w?.pviews), watchSeconds7d: n(w?.watch), watchSecondsPrev7d: n(w?.pwatch) },
      sparks: { thisMonth: sparks._sum.amount ?? 0, givers },
      money: { income30dCents: income._sum.usdCents ?? 0, owedToCreatorsCents: n(owed._sum.confirmedBalanceCents), payoutsWaiting: payouts._count, payoutsWaitingCents: n(payouts._sum.amountCents) },
      costs,
      attention: { reports, applications, businesses, campaigns, failedVideos24h: failed, stuckVideos: stuck, payouts: payouts._count },
      series: series.map((r) => ({ day: iso(r.day), signups: n(r.signups), uploads: n(r.uploads), views: n(r.views), watchSeconds: n(r.watch), sparks: n(r.sparks) })),
      topSpaces: top.map((r) => ({ id: r.id, handle: r.handle, name: r.name, followers: n(r.followers), views: n(r.views), watchSeconds: n(r.watch), sparks: n(r.sparks) })),
    };
  }
}
