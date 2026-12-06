import { BadRequestException, Controller, Get, Query } from '@nestjs/common';
import { ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { PrismaService } from '../database/prisma.service';
import { RequireAuth } from '../common/auth.guard';

const DAY = 86_400_000;
/** Positions reported together: the first row of a grid one by one, then wider bands. */
const BANDS: Array<[number, number, string]> = [[1, 1, '1'], [2, 2, '2'], [3, 3, '3'], [4, 4, '4'], [5, 8, '5-8'], [9, 16, '9-16'], [17, 24, '17-24'], [25, 50, '25+'], [0, 0, 'unknown']];
const band = (p: number) => BANDS.find(([a, b]) => p >= a && p <= b)?.[2] ?? 'unknown';

interface Cell { impressions: number; views: number; watchSeconds: number }
const rate = (c: Cell) => ({
  ...c,
  /** Views ÷ impressions, percent. */
  clickThroughRate: c.impressions ? Math.round((c.views / c.impressions) * 1000) / 10 : null,
  /** Watch time each card shown earned: the number the weights should raise (ALGORITHM.md, "Tuning"). */
  watchSecondsPerImpression: c.impressions ? Math.round((c.watchSeconds / c.impressions) * 10) / 10 : null,
  averageViewSeconds: c.views ? Math.round(c.watchSeconds / c.views) : 0,
});
const add = (m: Map<string, Cell>, k: string, r: Cell) => { const c = m.get(k) ?? { impressions: 0, views: 0, watchSeconds: 0 }; c.impressions += r.impressions; c.views += r.views; c.watchSeconds += r.watchSeconds; m.set(k, c); };

/** How the feeds perform, for tuning the recommendation weights: per source, per reason "For you" gave, per position. */
@ApiTags('admin')
@Controller('admin/recommendations')
@RequireAuth('ADMIN')
export class RecommendReportController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('report')
  @ApiOperation({ summary: 'Feed performance over 1-90 days: impressions, click-through rate and watch time per impression, by source, by "For you" reason and by position' })
  @ApiQuery({ name: 'days', required: false })
  async report(@Query('days') daysQ?: string) {
    const days = Number(daysQ ?? 7);
    if (!Number.isInteger(days) || days < 1 || days > 90) throw new BadRequestException('Choose 1 to 90 days.');
    const since = new Date(new Date(new Date().toISOString().slice(0, 10)).getTime() - (days - 1) * DAY);
    const rows = await this.prisma.feedStat.findMany({ where: { day: { gte: since } } });
    const bySource = new Map<string, Cell>(), byReason = new Map<string, Cell>(), byPosition = new Map<string, Cell>();
    for (const r of rows) {
      const c = { impressions: r.impressions, views: r.views, watchSeconds: Number(r.watchSeconds) };
      add(bySource, r.source, c);
      if (r.source === 'for-you') { add(byReason, r.reason, c); add(byPosition, band(r.position), c); }
    }
    const list = (m: Map<string, Cell>) => [...m].map(([key, c]) => ({ key, ...rate(c) }));
    const order = BANDS.map((b) => b[2]);
    return {
      days, from: since.toISOString().slice(0, 10),
      bySource: list(bySource).sort((a, b) => b.impressions - a.impressions).map(({ key, ...c }) => ({ source: key, ...c })),
      forYou: {
        byReason: list(byReason).sort((a, b) => b.impressions - a.impressions).map(({ key, ...c }) => ({ reason: key, ...c })),
        byPosition: list(byPosition).sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key)).map(({ key, ...c }) => ({ position: key, ...c })),
      },
    };
  }
}
