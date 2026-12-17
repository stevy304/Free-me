import { BadRequestException, Body, Controller, Get, Inject, NotFoundException, Param, Post, Put } from '@nestjs/common';
import { ApiOperation, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { IsIn, IsInt, IsOptional, IsUUID, Max, Min } from 'class-validator';
import { CurrentAuth, RequireAuth } from '../common/auth.guard';
import type { AuthContext } from '../common/request';
import { AuditService } from '../common/audit.service';
import { RateLimitService } from '../common/rate-limit.service';
import { APP_CONFIG, type AppConfig } from '../config/config';
import { PrismaService } from '../database/prisma.service';
import { MediaQueue } from '../media/queue';
import { forgetHotVideo } from '../engagement/hot-video';
import { feedsChanged } from '../catalog/feed-cache';
import { BillingService, PayDto, paymentView } from './billing.controller';

/** Months a viewer can pay for at once. */
export const MEMBERSHIP_MONTHS = [1, 3, 12] as const;
/** The weekly pass lasts this many days. */
export const PASS_DAYS = 7;

class EarningDto {
  @ApiProperty({ enum: ['FREE', 'PAID'] }) @IsIn(['FREE', 'PAID']) mode!: 'FREE' | 'PAID';
  @ApiPropertyOptional({ description: 'PAID: the monthly price in US cents ($0.50 to $50)' }) @IsOptional() @IsInt() @Min(50) @Max(5000) priceUsdCents?: number;
  @ApiPropertyOptional({ description: 'PAID: an optional 7-day pass in US cents ($0.10 to $10, charged in RWF by MoMo); null stops selling it', nullable: true })
  @IsOptional() @IsInt() @Min(10) @Max(1000) weekUsdCents?: number | null;
}
class JoinDto extends PayDto {
  @ApiPropertyOptional({ enum: MEMBERSHIP_MONTHS }) @IsOptional() @IsInt() @IsIn([...MEMBERSHIP_MONTHS]) months?: number;
  @ApiPropertyOptional({ enum: [PASS_DAYS], description: 'The weekly pass instead of months' }) @IsOptional() @IsInt() @IsIn([PASS_DAYS]) days?: number;
  @ApiProperty({ description: 'A new UUID per checkout; a retry reuses it' }) @IsUUID() requestId!: string;
}

/**
 * Free or paid Spaces (MONETISATION.md, "Free or paid Space"). A creator chooses how their Space earns:
 * - FREE: the existing model (community pool by watch time, Sparks and views; ads; the Plus share);
 * - PAID: viewers buy a monthly membership to watch the Space's members-only videos. The money goes to the creator's
 *   own balance (less MEMBERSHIP_FEE_BPS, 0 by default), pending until the settlement is checked, then withdrawable.
 *   A paid Space leaves the community pool and ad share; its Moments and other videos stay free for everyone.
 */
@ApiTags('billing')
@Controller()
export class MembershipController {
  constructor(private readonly prisma: PrismaService, private readonly billing: BillingService, private readonly limits: RateLimitService,
    private readonly audit: AuditService, private readonly queue: MediaQueue, @Inject(APP_CONFIG) private readonly config: AppConfig) {}

  private creatorCents(usdCents: number) { return usdCents - Math.round(usdCents * this.config.membershipFeeBps / 10_000); }

  @Get('spaces/:handle/membership')
  @ApiOperation({ summary: 'How a Space earns, its membership price, and whether the viewer is a member' })
  async view(@Param('handle') handle: string, @CurrentAuth() auth: AuthContext | null) {
    const ch = await this.prisma.channel.findUnique({ where: { handle }, include: { payoutAccount: { select: { status: true } } } });
    if (!ch) throw new NotFoundException('Space not found.');
    const owner = auth?.user.id === ch.userId;
    const [mine, members, membersOnly] = await Promise.all([
      auth ? this.prisma.spaceMembership.findUnique({ where: { userId_channelId: { userId: auth.user.id, channelId: ch.id } }, select: { until: true } }) : null,
      owner ? this.prisma.spaceMembership.count({ where: { channelId: ch.id, until: { gt: new Date() } } }) : null,
      this.prisma.video.count({ where: { channelId: ch.id, membersOnly: true, status: 'READY', visibility: { not: 'PRIVATE' }, takenDownAt: null } }),
    ]);
    const price = ch.membershipUsdCents ?? 0;
    return {
      mode: ch.earningMode, priceUsdCents: ch.earningMode === 'PAID' ? price : null,
      weekUsdCents: ch.earningMode === 'PAID' ? ch.membershipWeekUsdCents : null,
      // Joining works once the creator's payout account was reviewed (money must have somewhere to go).
      open: ch.earningMode === 'PAID' && price > 0 && ch.payoutAccount?.status === 'VERIFIED',
      membersOnlyVideos: membersOnly, months: MEMBERSHIP_MONTHS, feeBps: this.config.membershipFeeBps,
      member: mine && mine.until > new Date() ? { until: mine.until } : null,
      ...(owner ? { owner: { members, payoutReviewed: ch.payoutAccount?.status === 'VERIFIED', creatorCentsPerMonth: price ? this.creatorCents(price) : null } } : {}),
    };
  }

  @Put('channels/mine/earning')
  @RequireAuth()
  @ApiOperation({ summary: 'Choose how my Space earns: FREE (pool, ads, Sparks) or PAID (monthly membership)' })
  async choose(@CurrentAuth() auth: AuthContext, @Body() body: EarningDto) {
    const ch = await this.prisma.channel.findUnique({ where: { userId: auth.user.id }, include: { payoutAccount: { select: { status: true } } } });
    if (!ch) throw new NotFoundException('Create your Space first.');
    if (body.mode === 'PAID') {
      if (!body.priceUsdCents) throw new BadRequestException('Choose a monthly price.');
      if (body.weekUsdCents && body.weekUsdCents >= body.priceUsdCents) throw new BadRequestException('A week must cost less than a month.');
      if (ch.payoutAccount?.status !== 'VERIFIED') throw new BadRequestException('Add your payout account in Creator Hub → Money and have it reviewed first: membership money is paid there.');
      await this.prisma.$transaction([
        this.prisma.channel.update({ where: { id: ch.id }, data: { earningMode: 'PAID', membershipUsdCents: body.priceUsdCents, ...(body.weekUsdCents !== undefined ? { membershipWeekUsdCents: body.weekUsdCents } : {}) } }),
        // One or the other: a paid Space leaves the community pool, ads share and Plus share (it can join again later).
        this.prisma.creatorEligibility.updateMany({ where: { channelId: ch.id, isEligible: true }, data: { isEligible: false, rejectionReason: 'Left for a paid Space (membership)' } }),
      ]);
    } else {
      const locked = await this.prisma.video.findMany({ where: { channelId: ch.id, membersOnly: true }, select: { id: true, hlsMasterKey: true } });
      await this.prisma.$transaction([
        this.prisma.channel.update({ where: { id: ch.id }, data: { earningMode: 'FREE' } }),
        // Free again: every video is for everyone (members keep nothing they lose).
        this.prisma.video.updateMany({ where: { channelId: ch.id, membersOnly: true }, data: { membersOnly: false } }),
      ]);
      for (const v of locked) { forgetHotVideo(v.id); if (v.hlsMasterKey) await this.queue.add({ name: 'relocate', videoId: v.id }); }
      if (locked.length) await feedsChanged();
    }
    await this.audit.record({ userId: auth.user.id, action: 'SPACE_EARNING_CHANGED', entityType: 'Channel', entityId: ch.id, details: { mode: body.mode, priceUsdCents: body.priceUsdCents ?? null, weekUsdCents: body.weekUsdCents ?? null } });
    return this.view(ch.handle, auth);
  }

  @Post('spaces/:handle/membership')
  @RequireAuth()
  @ApiOperation({ summary: 'Pay for a membership of a paid Space (a 7-day pass, or 1, 3 or 12 months); the creator is credited when it is paid' })
  async join(@CurrentAuth() auth: AuthContext, @Param('handle') handle: string, @Body() body: JoinDto) {
    await this.limits.consume(`membership:${auth.user.id}`, 10, 3600);
    const ch = await this.prisma.channel.findUnique({ where: { handle }, include: { payoutAccount: { select: { status: true } } } });
    if (!ch) throw new NotFoundException('Space not found.');
    if (ch.userId === auth.user.id) throw new BadRequestException('This is your own Space.');
    const key = `membership:${auth.user.id}:${body.requestId}`;
    const existing = await this.prisma.payment.findUnique({ where: { requestKey: key } });
    if (!body.days === !body.months) throw new BadRequestException('Choose a week or a number of months.');
    const week = body.days === PASS_DAYS;
    const price = (week ? ch.membershipWeekUsdCents : ch.membershipUsdCents) ?? 0;
    if (!existing && (ch.earningMode !== 'PAID' || !price || ch.payoutAccount?.status !== 'VERIFIED')) throw new BadRequestException(week ? 'This Space has no weekly pass.' : 'This Space is not taking members right now.');
    const months = body.months ?? 0;
    const usdCents = existing?.usdCents ?? (week ? price : price * months);
    const payment = await this.billing.attempt(() => this.billing.start(auth.user, {
      purpose: 'SPACE_MEMBERSHIP', supportChannelId: ch.id, requestKey: key, usdCents, ...(week ? { days: PASS_DAYS } : { months }), creatorCents: this.creatorCents(usdCents),
      method: body.method, phone: body.phone, description: week ? `${ch.name} weekly pass` : `${ch.name} membership, ${months} month${months > 1 ? 's' : ''}`,
      returnPath: `/channel/${encodeURIComponent(ch.handle)}?joined=1`,
    }));
    return { payment: paymentView(payment) };
  }
}
