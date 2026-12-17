import { Body, Controller, Get, Put } from '@nestjs/common';
import { ApiOperation, ApiProperty, ApiTags } from '@nestjs/swagger';
import { IsNumber, Max, Min } from 'class-validator';
import type { PrismaClient } from '@prisma/client';
import { CurrentAuth, RequireAuth } from '../common/auth.guard';
import type { AuthContext } from '../common/request';
import { PrismaService } from '../database/prisma.service';
import { AUDIO, AUDIO_LOW, LADDER, LOW_AUDIO_MAX_SHORT } from '../media/ladder';

/**
 * The cost meter (Administration → Overview): what running Getplay costs this month next to what it earns, so a small
 * team on a fixed budget sees trouble before the bill does. Prices are the administrator's own (their server, their
 * storage and delivery prices); the defaults fit one small server plus Cloudflare R2 (free egress) on a $50 budget.
 */
export interface CostSettings {
  /** The monthly limit, in US dollars. */
  budgetUsd: number;
  /** Fixed monthly costs: the server(s), domain, email and the like. */
  fixedUsd: number;
  /** Storage price per GB a month (R2: about $0.015). */
  storageUsdPerGb: number;
  /** Delivery price per GB sent to viewers (R2 egress is free; this covers its read requests and any CDN). */
  deliveryUsdPerGb: number;
}
export const COST_DEFAULTS: CostSettings = { budgetUsd: 50, fixedUsd: 20, storageUsdPerGb: 0.015, deliveryUsdPerGb: 0.01 };
const KEY = 'costs';
/** The warning starts at this share of the budget. */
export const WARN_SHARE = 0.8;

class CostSettingsDto implements CostSettings {
  @ApiProperty() @IsNumber() @Min(1) @Max(1_000_000) budgetUsd!: number;
  @ApiProperty() @IsNumber() @Min(0) @Max(1_000_000) fixedUsd!: number;
  @ApiProperty() @IsNumber() @Min(0) @Max(10) storageUsdPerGb!: number;
  @ApiProperty() @IsNumber() @Min(0) @Max(10) deliveryUsdPerGb!: number;
}

export async function costSettings(prisma: Pick<PrismaClient, 'appSetting'>): Promise<CostSettings> {
  const row = await prisma.appSetting.findUnique({ where: { key: KEY } }).catch(() => null);
  return { ...COST_DEFAULTS, ...(row?.value as Partial<CostSettings> | undefined) };
}

/** Kilobits a second sent for a picture this tall (video rung plus its audio), between the ladder's rungs. */
export function kbpsAt(short: number): number {
  const total = (i: number) => LADDER[i].kbps + (LADDER[i].short <= LOW_AUDIO_MAX_SHORT ? AUDIO_LOW.kbps : AUDIO.kbps);
  if (short <= LADDER[0].short) return total(0);
  for (let i = 1; i < LADDER.length; i++) {
    if (short <= LADDER[i].short) {
      const f = (short - LADDER[i - 1].short) / (LADDER[i].short - LADDER[i - 1].short);
      return total(i - 1) + f * (total(i) - total(i - 1));
    }
  }
  return total(LADDER.length - 1);
}
/** GB sent in an hour at 360p, used until the players have reported what they show. */
export const DEFAULT_GB_PER_HOUR = (kbpsAt(360) * 3600) / 8 / 1e6;

const GB = 1e9;
const round = (v: number, d = 2) => Math.round(v * 10 ** d) / 10 ** d;

/** This month so far, and where it is heading. */
export async function costMeter(prisma: PrismaClient, now = new Date()) {
  const s = await costSettings(prisma);
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const monthEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  const share = Math.min(1, Math.max(1 / 24 / 31, (now.getTime() - monthStart.getTime()) / (monthEnd.getTime() - monthStart.getTime())));
  const day = monthStart.toISOString().slice(0, 10);
  const [qoe, counted, renditions, sources, income] = await Promise.all([
    // What players reported: seconds played and the picture height shown, per row (country, device, network...).
    prisma.$queryRaw<Array<{ played: bigint; quality: bigint }>>`SELECT "playedSeconds" AS played, "qualitySeconds" AS quality FROM "QoeHourly" WHERE "hour" >= ${monthStart} AND "playedSeconds" > 0`,
    prisma.$queryRaw<Array<{ watch: bigint | null }>>`SELECT SUM("watchSeconds")::bigint AS watch FROM "VideoDailyStat" WHERE "day" >= ${day}::date`,
    prisma.videoRendition.aggregate({ _sum: { fileSizeBytes: true } }),
    prisma.video.aggregate({ _sum: { sourceSizeBytes: true } }),
    prisma.payment.aggregate({ where: { status: 'SUCCEEDED', paidAt: { gte: monthStart }, provider: { not: 'credit' } }, _sum: { usdCents: true } }),
  ]);
  let reportedSeconds = 0; let reportedGb = 0; let heightSeconds = 0;
  for (const r of qoe) {
    const played = Number(r.played);
    const height = Number(r.quality) / played;
    reportedSeconds += played; heightSeconds += Number(r.quality);
    reportedGb += (played * kbpsAt(height)) / 8 / 1e6;
  }
  const gbPerHour = reportedSeconds > 60 ? reportedGb / (reportedSeconds / 3600) : DEFAULT_GB_PER_HOUR;
  // Counted watch time can be more than the players reported (older apps, blocked reports): take the larger.
  const hours = Math.max(reportedSeconds, Number(counted[0]?.watch ?? 0)) / 3600;
  const deliveryGb = hours * gbPerHour;
  const storageGb = (Number(renditions._sum.fileSizeBytes ?? 0) + Number(sources._sum.sourceSizeBytes ?? 0)) / GB;

  const delivery = deliveryGb * s.deliveryUsdPerGb;
  const storageMonth = storageGb * s.storageUsdPerGb;
  const spent = s.fixedUsd * share + storageMonth * share + delivery;
  const projected = s.fixedUsd + storageMonth + delivery / share;
  const incomeUsd = (income._sum.usdCents ?? 0) / 100;
  const level = projected >= s.budgetUsd ? 'over' : projected >= s.budgetUsd * WARN_SHARE ? 'near' : 'ok';
  // How many more hours of watching the budget allows this month, at today's mix of qualities.
  const perHour = gbPerHour * s.deliveryUsdPerGb;
  const headroomHours = perHour > 0 ? Math.max(0, (s.budgetUsd - projected) / perHour) : null;
  return {
    settings: s,
    month: day, monthShare: round(share, 3),
    watchHours: round(hours, 1), avgHeight: reportedSeconds ? Math.round(heightSeconds / reportedSeconds) : null,
    gbPerHour: round(gbPerHour, 3), deliveryGb: round(deliveryGb, 1), storageGb: round(storageGb, 1),
    usd: { fixed: round(s.fixedUsd), storage: round(storageMonth), delivery: round(delivery), spent: round(spent), projected: round(projected), income: round(incomeUsd) },
    // Fixed costs spread over a handful of hours say nothing yet: shown from 10 hours watched.
    costPerHourUsd: hours >= 10 ? round(spent / hours, 4) : null,
    deliveryPerHourUsd: round(perHour, 4),
    headroomHours: headroomHours === null ? null : Math.round(headroomHours),
    level,
  };
}

@ApiTags('admin')
@Controller('admin/costs')
@RequireAuth('ADMIN')
export class CostsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @ApiOperation({ summary: 'The cost meter: this month\'s estimated spend (server, storage, delivery) against the budget and income' })
  meter() { return costMeter(this.prisma); }

  @Put()
  @ApiOperation({ summary: 'Set the monthly budget and the prices the cost meter uses' })
  async save(@CurrentAuth() auth: AuthContext, @Body() body: CostSettingsDto) {
    const value: CostSettings = { budgetUsd: body.budgetUsd, fixedUsd: body.fixedUsd, storageUsdPerGb: body.storageUsdPerGb, deliveryUsdPerGb: body.deliveryUsdPerGb };
    await this.prisma.appSetting.upsert({ where: { key: KEY }, create: { key: KEY, value: { ...value }, updatedBy: auth.user.id }, update: { value: { ...value }, updatedBy: auth.user.id } });
    return costMeter(this.prisma);
  }
}
