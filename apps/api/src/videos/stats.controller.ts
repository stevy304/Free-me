import { BadRequestException, Controller, Get, NotFoundException, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { PrismaService } from '../database/prisma.service';
import { CurrentAuth, RequireAuth } from '../common/auth.guard';
import type { AuthContext } from '../common/request';
import { MediaUrls } from './media-urls';
import { Prisma } from '@prisma/client';
import { CARD_SOURCES, type TrafficSource } from '../media/sources';
import { monthOf } from '../engagement/sparks';

const PERIODS = [7, 28, 90, 365];
const DAY = 86_400_000;
const iso = (d: Date) => d.toISOString().slice(0, 10);

/** The last `days` days (UTC) ending today, oldest first. */
function window(days: number) {
  const end = new Date(`${iso(new Date())}T00:00:00Z`);
  const start = new Date(end.getTime() - (days - 1) * DAY);
  return { start, prevStart: new Date(start.getTime() - days * DAY), list: Array.from({ length: days }, (_, i) => iso(new Date(start.getTime() + i * DAY))) };
}

/** Percent with one decimal, or null with nothing to divide by. */
const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : null);

/**
 * Reach, like YouTube Studio: impressions (cards seen on screen), the impressions click-through rate (views from those
 * cards ÷ impressions), and views and watch time per traffic source (media/sources.ts). Views counted before sources
 * were recorded, or from apps that do not send one, are "other".
 */
async function reach(prisma: PrismaService, filter: Prisma.Sql, start: Date, totalViews: number, totalWatch: number) {
  const rows = await prisma.$queryRaw<Array<{ source: TrafficSource; impressions: bigint; views: bigint; watch: bigint }>>`
    SELECT s."source", SUM(s."impressions")::bigint AS impressions, SUM(s."views")::bigint AS views, SUM(s."watchSeconds")::bigint AS watch
    FROM "VideoSourceStat" s JOIN "Video" v ON v."id" = s."videoId" WHERE ${filter} AND s."day" >= ${iso(start)}::date GROUP BY s."source"`;
  const sources = rows.map((r) => ({ source: r.source as TrafficSource | 'other', impressions: Number(r.impressions), views: Number(r.views), watchSeconds: Number(r.watch) }));
  const known = sources.reduce((a, r) => ({ v: a.v + r.views, w: a.w + r.watchSeconds }), { v: 0, w: 0 });
  if (totalViews > known.v || totalWatch > known.w) sources.push({ source: 'other', impressions: 0, views: Math.max(0, totalViews - known.v), watchSeconds: Math.max(0, totalWatch - known.w) });
  const cards = sources.filter((r) => (CARD_SOURCES as readonly string[]).includes(r.source));
  const impressions = cards.reduce((a, r) => a + r.impressions, 0);
  const fromImpressions = cards.reduce((a, r) => a + r.views, 0);
  return {
    impressions,
    viewsFromImpressions: fromImpressions,
    clickThroughRate: pct(fromImpressions, impressions),
    sources: sources.filter((r) => r.views || r.impressions || r.watchSeconds).sort((a, b) => b.views - a.views || b.impressions - a.impressions).map((r) => ({
      ...r, averageViewSeconds: r.views ? Math.round(r.watchSeconds / r.views) : 0,
      clickThroughRate: (CARD_SOURCES as readonly string[]).includes(r.source) ? pct(r.views, r.impressions) : null,
    })),
  };
}

/**
 * Creator Hub stats: how the Space and each video are doing, from the daily view counts and follows. Every Space owner
 * sees their own (free Spaces that post only Moments too); nothing here reaches another Space.
 */
@ApiTags('creator hub')
@Controller('hub')
@RequireAuth()
export class StatsController {
  constructor(private readonly prisma: PrismaService, private readonly urls: MediaUrls) {}

  private period(days?: string) {
    const d = Number(days ?? 28);
    if (!PERIODS.includes(d)) throw new BadRequestException(`Choose a period of ${PERIODS.join(', ')} days.`);
    return d;
  }

  @Get('stats')
  @ApiOperation({ summary: 'My Space over a period (7, 28, 90 or 365 days): views, watch time and new followers per day, totals with the previous period, top videos' })
  @ApiQuery({ name: 'days', required: false })
  async overview(@CurrentAuth() auth: AuthContext, @Query('days') daysQ?: string) {
    const days = this.period(daysQ);
    const channel = await this.prisma.channel.findUnique({ where: { userId: auth.user.id } });
    if (!channel) throw new NotFoundException('Create your Space first.');
    const { start, prevStart, list } = window(days);
    const [daily, prev, follows, prevFollows, top] = await Promise.all([
      this.prisma.$queryRaw<Array<{ day: Date; views: bigint; watch: bigint; invalid: bigint }>>`
        SELECT s."day", SUM(s."views")::bigint AS views, SUM(s."watchSeconds")::bigint AS watch, SUM(s."invalidViews")::bigint AS invalid FROM "VideoDailyStat" s JOIN "Video" v ON v."id" = s."videoId"
        WHERE v."channelId" = ${channel.id} AND s."day" >= ${iso(start)}::date GROUP BY s."day"`,
      this.prisma.$queryRaw<Array<{ views: bigint | null; watch: bigint | null }>>`
        SELECT SUM(s."views")::bigint AS views, SUM(s."watchSeconds")::bigint AS watch FROM "VideoDailyStat" s JOIN "Video" v ON v."id" = s."videoId"
        WHERE v."channelId" = ${channel.id} AND s."day" >= ${iso(prevStart)}::date AND s."day" < ${iso(start)}::date`,
      this.prisma.$queryRaw<Array<{ day: Date; n: bigint }>>`
        SELECT "createdAt"::date AS day, COUNT(*)::bigint AS n FROM "Subscription" WHERE "channelId" = ${channel.id} AND "createdAt" >= ${iso(start)}::date GROUP BY 1`,
      this.prisma.subscription.count({ where: { channelId: channel.id, createdAt: { gte: prevStart, lt: start } } }),
      this.prisma.$queryRaw<Array<{ videoId: string; views: bigint; watch: bigint }>>`
        SELECT s."videoId", SUM(s."views")::bigint AS views, SUM(s."watchSeconds")::bigint AS watch FROM "VideoDailyStat" s JOIN "Video" v ON v."id" = s."videoId"
        WHERE v."channelId" = ${channel.id} AND s."day" >= ${iso(start)}::date GROUP BY s."videoId" ORDER BY views DESC, watch DESC LIMIT 10`,
    ]);
    const byDay = new Map(daily.map((d) => [iso(d.day), d]));
    const followsByDay = new Map(follows.map((f) => [iso(f.day), Number(f.n)]));
    const series = list.map((day) => ({ day, views: Number(byDay.get(day)?.views ?? 0), watchSeconds: Number(byDay.get(day)?.watch ?? 0), newFollowers: followsByDay.get(day) ?? 0 }));
    const sum = (k: 'views' | 'watchSeconds' | 'newFollowers') => series.reduce((a, d) => a + d[k], 0);
    const videos = top.length ? await this.prisma.video.findMany({ where: { id: { in: top.map((t) => t.videoId) } } }) : [];
    const reachNow = await reach(this.prisma, Prisma.sql`v."channelId" = ${channel.id}`, start, sum('views'), sum('watchSeconds'));
    const vById = new Map(videos.map((v) => [v.id, v]));
    return {
      days, from: list[0], to: list.at(-1),
      totals: {
        views: sum('views'), watchSeconds: sum('watchSeconds'), newFollowers: sum('newFollowers'), followers: channel.subscriberCount,
        // Views not counted because they looked automated or abusive (media/view-quality.ts), like YouTube's removed views.
        invalidViews: daily.reduce((a, d) => a + Number(d.invalid ?? 0), 0),
        previous: { views: Number(prev[0]?.views ?? 0), watchSeconds: Number(prev[0]?.watch ?? 0), newFollowers: prevFollows },
      },
      series,
      reach: reachNow,
      topVideos: await Promise.all(top.filter((t) => vById.has(t.videoId)).map(async (t) => {
        const v = vById.get(t.videoId)!;
        const views = Number(t.views);
        const averageViewSeconds = views ? Math.round(Number(t.watch) / views) : 0;
        return { id: v.id, title: v.title, thumbnailUrl: await this.urls.thumb(v), durationSeconds: v.durationSeconds, views, watchSeconds: Number(t.watch), averageViewSeconds,
          averagePercentViewed: v.durationSeconds ? Math.min(100, pct(averageViewSeconds, v.durationSeconds) ?? 0) : null };
      })),
    };
  }

  @Get('sparks')
  @ApiOperation({ summary: 'Sparks my Space received: this month, last month, all time, per day for 30 days, by video, and the last community pool payment' })
  async sparks(@CurrentAuth() auth: AuthContext) {
    const channel = await this.prisma.channel.findUnique({ where: { userId: auth.user.id } });
    if (!channel) throw new NotFoundException('Create your Space first.');
    const month = monthOf();
    const lastMonth = monthOf(new Date(month.getTime() - DAY));
    const { start, list } = window(30);
    const [thisM, lastM, all, givers, daily, byVideo, pool] = await Promise.all([
      this.prisma.sparkGift.aggregate({ where: { channelId: channel.id, month }, _sum: { amount: true } }),
      this.prisma.sparkGift.aggregate({ where: { channelId: channel.id, month: lastMonth }, _sum: { amount: true } }),
      this.prisma.sparkGift.aggregate({ where: { channelId: channel.id }, _sum: { amount: true } }),
      this.prisma.sparkGift.groupBy({ by: ['userId'], where: { channelId: channel.id, month } }),
      this.prisma.$queryRaw<Array<{ day: Date; n: bigint }>>`
        SELECT "createdAt"::date AS day, SUM("amount")::bigint AS n FROM "SparkGift" WHERE "channelId" = ${channel.id} AND "createdAt" >= ${iso(start)}::date GROUP BY 1`,
      this.prisma.sparkGift.groupBy({ by: ['videoId'], where: { channelId: channel.id, month }, _sum: { amount: true }, orderBy: { _sum: { amount: 'desc' } }, take: 5 }),
      this.prisma.revenueLedger.findFirst({ where: { channelId: channel.id, sourceType: 'COMMUNITY_POOL' }, orderBy: { createdAt: 'desc' } }),
    ]);
    const byDay = new Map(daily.map((d) => [iso(d.day), Number(d.n)]));
    const videos = byVideo.length ? await this.prisma.video.findMany({ where: { id: { in: byVideo.map((v) => v.videoId) } } }) : [];
    const vById = new Map(videos.map((v) => [v.id, v]));
    return {
      thisMonth: thisM._sum.amount ?? 0, lastMonth: lastM._sum.amount ?? 0, allTime: all._sum.amount ?? 0, supporters: givers.length,
      resetsAt: new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + 1, 1)),
      series: list.map((day) => ({ day, sparks: byDay.get(day) ?? 0 })),
      topVideos: await Promise.all(byVideo.filter((b) => vById.has(b.videoId)).map(async (b) => { const v = vById.get(b.videoId)!; return { id: v.id, title: v.title, thumbnailUrl: await this.urls.thumb(v), sparks: b._sum.amount ?? 0 }; })),
      lastPool: pool ? { month: pool.referenceId?.slice(0, 7) ?? null, amountCents: Number(pool.creatorShareCents), description: pool.description, at: pool.createdAt } : null,
    };
  }

  @Get('videos/:id/stats')
  @ApiOperation({ summary: 'One of my videos: views and watch time per day, lifetime totals, and how far signed-in viewers watch (retention)' })
  @ApiQuery({ name: 'days', required: false })
  async video(@CurrentAuth() auth: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Query('days') daysQ?: string) {
    const days = this.period(daysQ);
    const v = await this.prisma.video.findFirst({ where: { id, channel: { userId: auth.user.id } } });
    if (!v) throw new NotFoundException('Video not found.');
    const { start, list } = window(days);
    const [rows, retention] = await Promise.all([
      this.prisma.videoDailyStat.findMany({ where: { videoId: id, day: { gte: start } } }),
      // Share of signed-in viewers still watching at each 5% of the video (from where each one got to).
      v.durationSeconds > 0 ? this.prisma.$queryRaw<Array<{ b: number; n: bigint; total: bigint }>>`
        SELECT b::int AS b, COUNT(*) FILTER (WHERE h."completed" OR h."progressSeconds" >= b * ${v.durationSeconds}::float / 20)::bigint AS n, COUNT(*)::bigint AS total
        FROM generate_series(0, 20) b CROSS JOIN "WatchHistory" h WHERE h."videoId" = ${id} GROUP BY b ORDER BY b` : Promise.resolve([]),
    ]);
    const byDay = new Map(rows.map((r) => [iso(r.day), r]));
    const series = list.map((day) => ({ day, views: byDay.get(day)?.views ?? 0, watchSeconds: Number(byDay.get(day)?.watchSeconds ?? 0n) }));
    const viewers = Number(retention[0]?.total ?? 0);
    const viewCount = Number(v.viewCount);
    const periodViews = series.reduce((a, d) => a + d.views, 0);
    const periodWatch = series.reduce((a, d) => a + d.watchSeconds, 0);
    const avg = (watch: number, n: number) => (n ? Math.round(watch / n) : 0);
    // Average percentage viewed, as in YouTube Studio: average view duration ÷ length (a rewatch can pass 100%: capped).
    const avgPct = (watch: number, n: number) => (v.durationSeconds && n ? Math.min(100, pct(watch / n, v.durationSeconds) ?? 0) : null);
    return {
      days, from: list[0], to: list.at(-1),
      video: { id: v.id, title: v.title, durationSeconds: v.durationSeconds, publishedAt: v.publishedAt },
      lifetime: { views: viewCount, watchSeconds: Number(v.watchTimeSeconds), likes: v.likeCount, comments: v.commentCount, averageViewSeconds: avg(Number(v.watchTimeSeconds), viewCount),
        averagePercentViewed: avgPct(Number(v.watchTimeSeconds), viewCount) },
      period: { views: periodViews, watchSeconds: periodWatch, averageViewSeconds: avg(periodWatch, periodViews), averagePercentViewed: avgPct(periodWatch, periodViews) },
      series,
      reach: await reach(this.prisma, Prisma.sql`v."id" = ${id}`, start, periodViews, periodWatch),
      // Too few viewers make a misleading curve: shown from 5 signed-in viewers.
      retention: viewers >= 5 ? { viewers, points: retention.map((r) => ({ at: r.b * 5, percent: Math.round((Number(r.n) / viewers) * 1000) / 10 })) } : { viewers, points: null },
    };
  }
}
