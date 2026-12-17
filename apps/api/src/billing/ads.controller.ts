import { BadRequestException, Body, Controller, ForbiddenException, Delete, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Post, Req } from '@nestjs/common';
import { authChanged } from '../auth/session-cache';
import { ApiOperation, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { ArrayMaxSize, IsArray, IsIn, IsInt, IsOptional, IsString, IsUUID, IsUrl, Length, Matches, Max, MaxLength, Min, ValidateIf } from 'class-validator';
import type { Advertiser, BusinessVerification, Campaign, Video } from '@prisma/client';
import { isCountryCode } from '@getplay/shared';
import { APP_CONFIG, type AppConfig } from '../config/config';
import { PrismaService } from '../database/prisma.service';
import { RedisService } from '../database/redis.service';
import { CurrentAuth, RequireAuth } from '../common/auth.guard';
import { RateLimitService } from '../common/rate-limit.service';
import { clientIp, type AppRequest, type AuthContext } from '../common/request';
import { LINKED_VIDEO } from '../catalog/serialize';
import { MediaUrls } from '../videos/media-urls';
import { adNetworks } from '../settings/ad-networks';
import { BillingService, PayDto, paymentView } from './billing.controller';
import type { ProviderName } from './providers';
import { adDayKey, adViewLimits, EARNINGS_CURRENCY, hasPlus, hasPremiumAccess } from './billing';
import { AD_PACK_IDS, adPack, adPacksView, countedAfterMs, LAUNCH_PACK, packCpm } from './ad-packs';

/** Ads show only on monetised channels: at most two per video (one before it, one halfway through long videos). */
export const MAX_ADS_PER_VIDEO = 2;
/** Videos at least this long also get an ad halfway through. */
export const MID_ROLL_MIN_SECONDS = 8 * 60;
export const AD_MIN_SECONDS = 5;
export const AD_MAX_SECONDS = 90;
export const SKIP_AFTER_SECONDS = 10;

const AD_ACTIONS = ['WEBSITE', 'MESSAGE', 'CALL', 'WHATSAPP', 'NONE'] as const;
const PHONE_ACTIONS: readonly string[] = ['CALL', 'WHATSAPP'];
/** A city or district as typed in profiles: compared in lower case, single spaces. */
const cityKey = (c: string) => c.trim().toLowerCase().replace(/\s+/g, ' ');
type AdAction = (typeof AD_ACTIONS)[number];

class CampaignDto {
  @ApiProperty() @IsString() @Length(2, 100) businessName!: string;
  @ApiProperty({ description: 'ISO 3166-1 alpha-2' }) @IsString() @Length(2, 2) country!: string;
  @ApiProperty({ description: 'Short line shown with the ad' }) @IsString() @Length(3, 90) headline!: string;
  @ApiPropertyOptional({ enum: AD_ACTIONS, description: 'The button under the ad: WEBSITE (default), MESSAGE (opens a conversation with your Space), CALL, WHATSAPP or NONE' }) @IsOptional() @IsIn(AD_ACTIONS) action?: AdAction;
  @ApiPropertyOptional({ description: 'The number CALL and WHATSAPP use, international format (+250788123456)' }) @ValidateIf((o: CampaignDto) => PHONE_ACTIONS.includes(o.action ?? '')) @IsString() @Matches(/^\+[1-9][0-9]{7,14}$/, { message: 'Enter the phone number in international format, like +250788123456.' }) phone?: string;
  @ApiPropertyOptional({ enum: AD_PACK_IDS, description: 'An individual\'s pack (p1, p3, p10, p30): its price and views; budgetUsdCents is then not needed' }) @IsOptional() @IsIn(AD_PACK_IDS) pack?: string;
  @ApiPropertyOptional({ description: 'Where "Visit website" leads (https); needed with WEBSITE' }) @ValidateIf((o: CampaignDto) => (o.action ?? 'WEBSITE') === 'WEBSITE') @IsUrl({ protocols: ['https'], require_protocol: true }) destinationUrl?: string;
  @ApiProperty({ description: 'One of your own videos, public or unlisted, 5–90 seconds' }) @IsUUID() videoId!: string;
  @ApiPropertyOptional({ description: 'Without a pack: funds for this ad in US cents (at least AD_MIN_BUDGET_USD_CENTS), spent per 1,000 watched views' }) @ValidateIf((o: CampaignDto) => !o.pack) @IsInt() @Min(1) @Max(10_000_000) budgetUsdCents?: number;
  @ApiPropertyOptional({ minimum: 1, maximum: 90, description: 'Spread the views over this many days (default 7)' }) @IsOptional() @IsInt() @Min(1) @Max(90) days?: number;
  @ApiPropertyOptional({ description: 'Countries to show it in; empty = everywhere' }) @IsOptional() @IsArray() @ArrayMaxSize(50) @IsString({ each: true }) targetCountries?: string[];
  @ApiPropertyOptional({ description: 'Cities or districts to show it in (viewers by the city in their profile); empty = anywhere' }) @IsOptional() @IsArray() @ArrayMaxSize(30) @IsString({ each: true }) @Length(2, 60, { each: true }) targetCities?: string[];
  @ApiPropertyOptional({ description: 'Topics (category ids) to show it with, before videos of those topics; empty = any' }) @IsOptional() @IsArray() @ArrayMaxSize(10) @IsUUID(undefined, { each: true }) targetCategoryIds?: string[];
  @IsOptional() @IsArray() @ArrayMaxSize(20) @IsUUID(undefined, { each: true }) targetVideoIds?: string[];
  @IsOptional() @IsArray() @ArrayMaxSize(20) @IsString({ each: true }) @Length(1, 50, { each: true }) targetChannelHandles?: string[];
}
class VerificationDto {
  @ApiProperty({ description: 'The business name as registered' }) @IsString() @Length(2, 100) businessName!: string;
  @ApiProperty({ description: 'Company registration number (RDB) or tax number (TIN)' }) @IsString() @Length(3, 60) registrationNumber!: string;
  @ApiProperty({ description: 'A phone number we can call to check' }) @IsString() @Length(6, 24) phone!: string;
  @ApiPropertyOptional() @IsOptional() @IsUrl({ protocols: ['https', 'http'], require_protocol: true }) website?: string;
}
/** Paying for an ad: any way of paying, or the account's ad credit. */
class AdPayDto {
  @ApiProperty({ enum: ['mtn_momo', 'airtel_money', 'flutterwave', 'manual', 'credit'] }) @IsIn(['mtn_momo', 'airtel_money', 'flutterwave', 'manual', 'credit']) method!: ProviderName | 'credit';
  @ApiPropertyOptional({ description: 'Mobile money number (methods mtn_momo and airtel_money)' }) @IsOptional() @IsString() @MaxLength(24) phone?: string;
}
class FundsDto extends AdPayDto {
  @ApiProperty({ description: 'Funds to add, in US cents (at least the minimum ad budget)' }) @IsInt() @Min(1) @Max(100_000_000) usdCents!: number;
}
class ImpressionDto {
  @ApiProperty() @IsUUID() campaignId!: string;
  /** The video it played with; between Moments, the Moment just before it. */
  @ApiProperty() @IsUUID() videoId!: string;
  @ApiPropertyOptional({ enum: ['PRE_ROLL', 'MOMENTS'] }) @IsOptional() @IsIn(['PRE_ROLL', 'MOMENTS']) placement?: 'PRE_ROLL' | 'MOMENTS';
}
class AdEventDto { @ApiProperty({ enum: ['VIEW', 'COMPLETE', 'SKIP', 'CLICK'], description: 'VIEW: watched for 5 seconds (or to the end of a shorter ad): the view counts' }) @IsIn(['VIEW', 'COMPLETE', 'SKIP', 'CLICK']) type!: string; @ApiProperty() @IsInt() @Min(0) @Max(3_600_000) ms!: number }

/** Thrown inside a transaction to undo marking a view counted when the budget is spent. */
class NotCounted extends Error {}

/** A rights holder earns from this video (an active "earn" claim, rights/claims.ts): its ads' money goes to them. */
async function earningClaim(prisma: PrismaService, videoId: string) {
  return !!(await prisma.contentClaim.findFirst({ where: { videoId, policy: 'MONETIZE', status: 'ACTIVE' }, select: { id: true } }));
}

/**
 * No ads for paying members (Plus, Family & TV, Premium). Administrators see ads like everyone else, so they can check
 * the ads they approve: their role alone is not an ad-free plan.
 */
async function adFree(prisma: PrismaService, auth: AuthContext) {
  return hasPlus(prisma, { ...auth.user, roles: auth.user.roles.filter((r) => r !== 'ADMIN') });
}

/** A campaign can show: running, inside its period (or its make-good period), with views left in its budget. */
const running = (c: Campaign, now: Date) => c.status === 'ACTIVE' && c.startDate <= now && (c.endDate > now || (!!c.deliverUntil && c.deliverUntil > now))
  && (!c.cpmRateCents || (c.impressionsCount + 1n) * BigInt(c.cpmRateCents) <= c.budgetAmountCents * 1000n);

const campaignView = (c: Campaign & { advertiser: Advertiser; video?: Pick<Video, 'id' | 'title' | 'durationSeconds'> | null }) => {
  const limits = adViewLimits(c);
  return {
  id: c.id, status: c.status, businessName: c.advertiser.businessName, headline: c.headline, action: c.action, destinationUrl: c.destinationUrl, days: c.days,
  dailyRateCents: c.dailyRateCents, totalCents: Number(c.budgetAmountCents), currency: c.currency,
  // Priced per 1,000 views (null for older campaigns priced per day): views bought, per day, and spent so far.
  cpmCents: c.cpmRateCents || null, viewsBought: limits?.total ?? null, viewsPerDay: limits?.perDay ?? null, spentCents: Number(c.spentAmountCents),
  deliverUntil: c.reviewedAt ? c.deliverUntil : null, targetCountries: c.targetCountries, targetVideoIds: c.targetVideoIds, targetChannelIds: c.targetChannelIds,
  startDate: c.reviewedAt ? c.startDate : null, endDate: c.reviewedAt ? c.endDate : null, reviewNote: c.reviewNote,
  pack: c.pack, launchOffer: c.launchOffer, phone: c.phone, targetCities: c.targetCities, targetCategoryIds: c.targetCategoryIds,
  // Watched views (5 seconds or the whole ad) and taps on its button (Visit, Message, Call or WhatsApp).
  impressions: Number(c.impressionsCount), clicks: Number(c.clicksCount), video: c.video ? { id: c.video.id, title: c.video.title, durationSeconds: c.video.durationSeconds } : null, createdAt: c.createdAt,
  };
};

/** The ad's Space: its picture and handle show who is advertising. */
const AD_CHANNEL = { channel: { select: { handle: true, name: true, avatarUrl: true, isVerified: true } } } as const;
/** Who is advertising, as viewers see it: the business name, its Space's picture and handle, and whether the business is verified. */
const advertiserCard = (adv: { businessName: string; isVerified: boolean }, ch: { handle: string; name: string; avatarUrl: string | null; isVerified: boolean }) =>
  ({ name: adv.businessName, avatarUrl: ch.avatarUrl, handle: ch.handle, verified: adv.isVerified || ch.isVerified });

@ApiTags('ads')
@Controller()
export class AdsController {
  constructor(private readonly prisma: PrismaService, private readonly billing: BillingService, private readonly urls: MediaUrls, private readonly redis: RedisService, private readonly limits: RateLimitService, @Inject(APP_CONFIG) private readonly config: AppConfig) {}

  private async withVideos<T extends Campaign>(rows: T[]) {
    const ids = rows.map((r) => r.videoId).filter((x): x is string => !!x);
    const videos = new Map((await this.prisma.video.findMany({ where: { id: { in: ids } }, select: { id: true, title: true, durationSeconds: true } })).map((v) => [v.id, v]));
    return rows.map((r) => ({ ...r, video: r.videoId ? videos.get(r.videoId) ?? null : null }));
  }

  @Get('ads/campaigns')
  @RequireAuth()
  @ApiOperation({ summary: 'My ad campaigns with their results' })
  async mine(@CurrentAuth() auth: AuthContext) {
    const adv = await this.prisma.advertiser.findUnique({ where: { userId: auth.user.id } });
    const rows = adv ? await this.prisma.campaign.findMany({ where: { advertiserId: adv.id }, orderBy: { createdAt: 'desc' }, include: { advertiser: true }, take: 100 }) : [];
    const launchOffer = !rows.some((c) => c.status !== 'DRAFT' && c.status !== 'REJECTED');
    return { business: adv ? { name: adv.businessName, country: adv.country, creditCents: Number(adv.creditBalanceCents) } : null, launchOffer, packs: adPacksView(), campaigns: (await this.withVideos(rows)).map(campaignView) };
  }

  @Post('ads/campaigns')
  @RequireAuth()
  @ApiOperation({ summary: 'Create an ad campaign (a draft until it is paid)' })
  async create(@CurrentAuth() auth: AuthContext, @Body() body: CampaignDto) {
    await this.limits.consume(`ads:create:${auth.user.id}`, 30, 3600);
    if (!isCountryCode(body.country)) throw new BadRequestException('Choose your business country from the list.');
    const targets = [...new Set((body.targetCountries ?? []).map((c) => c.toUpperCase()))];
    if (targets.some((c) => !isCountryCode(c))) throw new BadRequestException('Choose target countries from the list.');
    const v = await this.prisma.video.findUnique({ where: { id: body.videoId }, include: { channel: true } });
    if (!v || v.channel.userId !== auth.user.id) throw new BadRequestException('Choose one of your own videos as the ad.');
    if (v.status !== 'READY' || v.takenDownAt) throw new BadRequestException('The ad video must have finished processing.');
    if (v.visibility === 'PRIVATE') throw new BadRequestException('Make the ad video Unlisted (or Public) so viewers can play it.');
    if (v.durationSeconds < AD_MIN_SECONDS || v.durationSeconds > AD_MAX_SECONDS) throw new BadRequestException(`An ad must be between ${AD_MIN_SECONDS} and ${AD_MAX_SECONDS} seconds long.`);
    const targetVideoIds = [...new Set(body.targetVideoIds ?? [])];
    const handles = [...new Set((body.targetChannelHandles ?? []).map((h) => h.trim().toLowerCase().replace(/^@/, '')))];
    const [videoCount, channels] = await Promise.all([
      this.prisma.video.count({ where: { id: { in: targetVideoIds, not: v.id }, ...LINKED_VIDEO, visibility: 'PUBLIC', isAd: false, isShort: false } }),
      this.prisma.channel.findMany({ where: { handle: { in: handles } }, select: { id: true } }),
    ]);
    if (videoCount !== targetVideoIds.length || channels.length !== handles.length) {
      throw new BadRequestException('Choose existing public videos and valid channel handles for ad placements.');
    }
    const cities = [...new Set((body.targetCities ?? []).map(cityKey).filter(Boolean))];
    const categories = [...new Set(body.targetCategoryIds ?? [])];
    if (categories.length && await this.prisma.category.count({ where: { id: { in: categories } } }) !== categories.length) throw new BadRequestException('Choose topics from the list.');
    const action = body.action ?? 'WEBSITE';
    const { adCpmUsdCents: businessCpm, adMinBudgetUsdCents: minimum } = await this.billing.settings();
    // A pack: its price and views (the first one twice the views); otherwise any amount at the business rate.
    const pack = adPack(body.pack);
    const before = await this.prisma.advertiser.findUnique({ where: { userId: auth.user.id }, select: { id: true } });
    const launchOffer = pack?.id === LAUNCH_PACK && !(before && await this.prisma.campaign.count({ where: { advertiserId: before.id, status: { notIn: ['DRAFT', 'REJECTED'] } } }));
    const budget = pack ? pack.usdCents : body.budgetUsdCents ?? 0;
    const cpm = pack ? packCpm(pack, launchOffer) : businessCpm;
    if (!pack && budget < minimum) throw new BadRequestException(`Add at least $${(minimum / 100).toFixed(2).replace(/\.00$/, '')} of funds.`);
    const days = body.days ?? 7;
    // Funds are spread evenly over the days chosen (the daily view limit); dailyRateCents is that share, for display.
    const rate = Math.ceil(budget / days);
    const c = await this.prisma.$transaction(async (tx) => {
      const adv = await tx.advertiser.upsert({
        where: { userId: auth.user.id }, update: { businessName: body.businessName.trim(), country: body.country.toUpperCase() },
        create: { userId: auth.user.id, businessName: body.businessName.trim(), country: body.country.toUpperCase(), businessType: 'business', currency: EARNINGS_CURRENCY },
      });
      if (!auth.user.roles.includes('ADVERTISER')) { await tx.user.update({ where: { id: auth.user.id }, data: { roles: { set: [...auth.user.roles, 'ADVERTISER'] } } }); authChanged(auth.user.id); }
      const now = new Date();
      return tx.campaign.create({ data: {
        advertiserId: adv.id, name: body.headline.trim(), headline: body.headline.trim(), action, destinationUrl: action === 'WEBSITE' ? body.destinationUrl! : '', phone: PHONE_ACTIONS.includes(action) ? body.phone! : null, videoId: v.id, days, dailyRateCents: rate, cpmRateCents: cpm,
        pack: pack?.id ?? null, launchOffer, targetCities: cities, targetCategoryIds: categories,
        currency: EARNINGS_CURRENCY, budgetAmountCents: BigInt(budget), targetCountries: targets, targetVideoIds, targetChannelIds: channels.map((ch) => ch.id), startDate: now, endDate: now,
      }, include: { advertiser: true } });
    });
    return { campaign: campaignView({ ...c, video: v }) };
  }

  private verificationView(v: BusinessVerification | null, priceUsdCents: number) {
    return {
      priceUsdCents,
      request: v ? { status: v.status, businessName: v.businessName, registrationNumber: v.registrationNumber, phone: v.phone, website: v.website, reviewNote: v.reviewNote, verifiedUntil: v.verifiedUntil, createdAt: v.createdAt } : null,
    };
  }

  @Get('ads/verification')
  @RequireAuth()
  @ApiOperation({ summary: 'My Verified business request: its status, and the price per year' })
  async verification(@CurrentAuth() auth: AuthContext) {
    const channel = await this.prisma.channel.findUnique({ where: { userId: auth.user.id }, include: { businessVerification: true } });
    return this.verificationView(channel?.businessVerification ?? null, (await this.billing.settings()).verificationUsdCents);
  }

  @Post('ads/verification')
  @RequireAuth()
  @ApiOperation({ summary: 'Ask for the Verified business badge: our team checks the details, then you pay for a year' })
  async requestVerification(@CurrentAuth() auth: AuthContext, @Body() body: VerificationDto) {
    await this.limits.consume(`verify:${auth.user.id}`, 5, 86_400, 'You sent several requests today. Try again tomorrow.');
    const channel = await this.prisma.channel.findUnique({ where: { userId: auth.user.id }, include: { businessVerification: true } });
    if (!channel) throw new BadRequestException('Create your Space first: the badge shows next to its name.');
    const current = channel.businessVerification;
    if (current && current.status !== 'REJECTED') throw new BadRequestException(current.status === 'PENDING' ? 'Your request is being checked.' : 'Your business is already checked.');
    const data = { businessName: body.businessName.trim(), registrationNumber: body.registrationNumber.trim(), phone: body.phone.trim(), website: body.website?.trim() || null, status: 'PENDING', reviewNote: null, reviewedAt: null };
    const v = await this.prisma.businessVerification.upsert({ where: { channelId: channel.id }, create: { channelId: channel.id, ...data }, update: data });
    return this.verificationView(v, (await this.billing.settings()).verificationUsdCents);
  }

  @Post('ads/verification/pay')
  @RequireAuth()
  @ApiOperation({ summary: 'Pay for a year of the Verified business badge (after our team approved the request)' })
  async payVerification(@CurrentAuth() auth: AuthContext, @Body() body: PayDto) {
    await this.limits.consume(`pay:${auth.user.id}`, 10, 3600, 'Too many payment attempts. Please wait a little.');
    const channel = await this.prisma.channel.findUnique({ where: { userId: auth.user.id }, include: { businessVerification: true } });
    const v = channel?.businessVerification;
    if (!v || (v.status !== 'APPROVED' && v.status !== 'ACTIVE')) throw new BadRequestException('Our team has to check your business first.');
    const usdCents = (await this.billing.settings()).verificationUsdCents;
    const p = await this.billing.attempt(() => this.billing.start(auth.user, { purpose: 'VERIFICATION', method: body.method, phone: body.phone, months: 12, usdCents, description: 'Getplay Verified business badge, 1 year', returnPath: '/studio/ads' }));
    return { payment: paymentView(p) };
  }

  private async own(auth: AuthContext, id: string) {
    const c = await this.prisma.campaign.findUnique({ where: { id }, include: { advertiser: true } });
    if (!c || c.advertiser.userId !== auth.user.id) throw new NotFoundException('Campaign not found.');
    return c;
  }

  @Post('ads/campaigns/:id/pay')
  @RequireAuth()
  @ApiOperation({ summary: 'Pay for a draft campaign; once paid it waits for review, then runs for the days bought' })
  async pay(@CurrentAuth() auth: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() body: AdPayDto) {
    await this.limits.consume(`pay:${auth.user.id}`, 10, 3600, 'Too many payment attempts. Please wait a little.');
    const c = await this.own(auth, id);
    if (c.status !== 'DRAFT') throw new BadRequestException('This campaign is already paid.');
    const current = await this.billing.settings();
    if (!c.pack && c.cpmRateCents > 0 && c.cpmRateCents < current.adCpmUsdCents) throw new BadRequestException('Prices have changed since this draft was created. Create a new campaign to confirm the current rate.');
    if (c.launchOffer && await this.prisma.campaign.count({ where: { advertiserId: c.advertiserId, id: { not: c.id }, status: { notIn: ['DRAFT', 'REJECTED'] } } })) {
      throw new BadRequestException('The launch offer (twice the views) is for your first ad, and you have paid for one already. Create the ad again to get the pack at its usual views.');
    }
    const usdCents = Number(c.budgetAmountCents);
    const method = body.method;
    const p = await this.billing.attempt(() => method === 'credit' ? this.billing.payWithCredit(auth.user.id, c.id, usdCents, true)
      : this.billing.start(auth.user, { purpose: 'AD_CAMPAIGN', method, phone: body.phone, campaignId: c.id, usdCents, description: 'Getplay ad funds', returnPath: '/studio/ads' }));
    return { payment: paymentView(p) };
  }

  @Post('ads/campaigns/:id/funds')
  @RequireAuth()
  @HttpCode(200)
  @ApiOperation({ summary: 'Add funds to a paid ad (running, paused, in review or finished): more views at the same price, delivered over proportionally more days' })
  async addFunds(@CurrentAuth() auth: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() body: FundsDto) {
    await this.limits.consume(`pay:${auth.user.id}`, 10, 3600, 'Too many payment attempts. Please wait a little.');
    const c = await this.own(auth, id);
    if (c.status === 'DRAFT') throw new BadRequestException('Pay for this ad first; then you can add more funds.');
    if (c.status === 'REJECTED') throw new BadRequestException('This ad was not approved. Create a new ad instead.');
    if (!c.cpmRateCents) throw new BadRequestException('This older ad is priced per day. Create a new ad to keep advertising.');
    if (c.pack) throw new BadRequestException('A pack is bought whole. Start a new ad with another pack to get more views.');
    const { adMinBudgetUsdCents: minimum, adCpmUsdCents: currentCpm } = await this.billing.settings();
    if (c.cpmRateCents < currentCpm) throw new BadRequestException('This campaign has an older rate. Create a new campaign at the current price to add more funds.');
    if (body.usdCents < minimum) throw new BadRequestException(`Add at least $${(minimum / 100).toFixed(minimum % 100 ? 2 : 0)}.`);
    const method = body.method;
    const p = await this.billing.attempt(() => method === 'credit' ? this.billing.payWithCredit(auth.user.id, c.id, body.usdCents, false)
      : this.billing.start(auth.user, { purpose: 'AD_CAMPAIGN', method, phone: body.phone, campaignId: c.id, usdCents: body.usdCents, description: 'Getplay ad funds', returnPath: '/studio/ads' }));
    return { payment: paymentView(p) };
  }

  @Post('ads/campaigns/:id/pause')
  @RequireAuth()
  @HttpCode(200)
  @ApiOperation({ summary: 'Pause or resume a running campaign (the end date does not move)' })
  async pause(@CurrentAuth() auth: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    const c = await this.own(auth, id);
    if (c.status !== 'ACTIVE' && c.status !== 'PAUSED') throw new BadRequestException('Only a running campaign can be paused.');
    const next = await this.prisma.campaign.update({ where: { id }, data: { status: c.status === 'ACTIVE' ? 'PAUSED' : 'ACTIVE' }, include: { advertiser: true } });
    return { campaign: campaignView((await this.withVideos([next]))[0]) };
  }

  @Delete('ads/campaigns/:id')
  @RequireAuth()
  @HttpCode(200)
  @ApiOperation({ summary: 'Delete an unpaid draft' })
  async remove(@CurrentAuth() auth: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    const c = await this.own(auth, id);
    if (c.status !== 'DRAFT') throw new BadRequestException('Only an unpaid draft can be deleted.');
    if (await this.prisma.payment.count({ where: { campaignId: id, status: 'PENDING' } })) throw new BadRequestException('A payment for this campaign is still in progress.');
    await this.prisma.campaign.delete({ where: { id } });
    return { deleted: true };
  }

  private async viewerCountry(auth: AuthContext | null, req: AppRequest) {
    return (await this.viewerPlace(auth, req)).country;
  }

  /** Where the viewer is: their profile's country (else the CDN's country header) and city. */
  private async viewerPlace(auth: AuthContext | null, req: AppRequest) {
    const profile = auth ? await this.prisma.profile.findUnique({ where: { userId: auth.user.id }, select: { country: true, city: true } }) : null;
    const header = req.headers['cf-ipcountry'];
    const country = (profile?.country ?? (typeof header === 'string' && /^[A-Z]{2}$/.test(header) ? header : null))?.toUpperCase() ?? null;
    return { country, city: profile?.city ? cityKey(profile.city) : null };
  }

  @Get('videos/:id/ads')
  @ApiOperation({ summary: 'Ads to play with this video: none, one before it, or also one halfway (at most two)' })
  async forVideo(@Param('id', ParseUUIDPipe) id: string, @CurrentAuth() auth: AuthContext | null, @Req() req: AppRequest) {
    // Plus, Family & TV and Premium: no ads (their subscription pays creators instead, by watch time).
    if (auth && await adFree(this.prisma, auth)) return { slots: [] };
    const v = await this.prisma.video.findFirst({ where: { id, ...LINKED_VIDEO }, include: { channel: { include: { eligibility: true, user: { select: { premiumUntil: true, roles: true } } } } } });
    const now = new Date();
    if (!v || v.isShort || v.isAd) return { slots: [] };
    // Business campaigns play before every video (untargeted ones anywhere, targeted ones where they aim). Google only
    // fills slots on monetised creators' videos and on copies a rights holder claimed to earn from (Content ID). Only
    // monetised hosts share ad money (BillingService.adDayShares); on the rest it stays with Getplay.
    const monetised = !!v.channel.eligibility?.isEligible || !!(await earningClaim(this.prisma, v.id));
    const { country, city } = await this.viewerPlace(auth, req);
    const candidates = await this.prisma.campaign.findMany({
      where: { status: 'ACTIVE', startDate: { lte: now }, videoId: { not: id }, AND: [
        // A city-targeted ad shows only to viewers in that city; a topic-targeted one only before videos of that topic.
        city ? { OR: [{ targetCities: { isEmpty: true } }, { targetCities: { has: city } }] } : { targetCities: { isEmpty: true } },
        { OR: [{ targetCategoryIds: { isEmpty: true } }, ...(v.categoryId ? [{ targetCategoryIds: { has: v.categoryId } }] : [])] },
        { OR: [{ endDate: { gt: now } }, { deliverUntil: { gt: now } }] },
        // A viewer whose country is unknown (no profile country, no country header) is not kept from country-targeted ads.
        country ? { OR: [{ targetCountries: { isEmpty: true } }, { targetCountries: { has: country } }] } : {},
        { OR: [{ targetVideoIds: { isEmpty: true }, targetChannelIds: { isEmpty: true } },
          ...(v.visibility === 'PUBLIC' ? [{ targetVideoIds: { has: id } }, { targetChannelIds: { has: v.channelId } }] : [])] },
      ] },
      include: { advertiser: true }, take: 50,
    });
    const ads = await this.prisma.video.findMany({ where: { id: { in: candidates.map((c) => c.videoId!).filter(Boolean) }, ...LINKED_VIDEO, mediaLocation: 'PUBLIC' }, include: AD_CHANNEL });
    const byId = new Map(ads.map((a) => [a.id, a]));
    // Campaigns that reached today's views or their budget leave the slots to others.
    const today = await this.redis.peek(candidates.map((c) => adDayKey(c.id, now)));
    const open = candidates.filter((c, i) => { const l = adViewLimits(c); return running(c, now) && (!l || today[i] < l.perDay); });
    const usable = open.filter((c) => c.videoId && byId.has(c.videoId)).sort(() => Math.random() - 0.5);
    const at = [0, ...(v.durationSeconds >= MID_ROLL_MIN_SECONDS ? [Math.floor(v.durationSeconds / 2)] : [])].slice(0, MAX_ADS_PER_VIDEO);
    // Ad networks only on monetised hosts' videos, never on videos made for children; in the admin's order. The player
    // picks video networks while watching and audio networks for podcasts and "Sound only".
    const tags = !v.madeForKids && monetised
      ? (await adNetworks(this.prisma, this.config)).networks.filter((n) => n.enabled).map((n) => ({ id: n.id, format: n.format, url: n.url }))
      : [];
    return {
      // A banner (AdSense) may show beside the video: same rules as the video ads, so Plus members and children's videos never get one.
      banner: !v.madeForKids && monetised,
      slots: at.map((t, i) => {
        const c = usable[i];
        // No business campaign for this slot: the ad networks may fill it, in order.
        if (!c) return tags.length ? { at: t, networks: tags, podcast: v.isPodcast } : null;
         const a = byId.get(c.videoId!)!;
        return { at: t, ad: { campaignId: c.id, headline: c.headline, businessName: c.advertiser.businessName, advertiser: advertiserCard(c.advertiser, a.channel), action: c.action, destinationUrl: c.destinationUrl || null, phone: c.phone, playbackUrl: this.urls.playback(a), thumbnailUrl: this.urls.publicThumb(a), durationSeconds: a.durationSeconds, skipAfterSeconds: SKIP_AFTER_SECONDS } };
      }).filter((x) => x !== null),
    };
  }

  @Get('moments/ads')
  @ApiOperation({ summary: 'An ad to show between Moments (none for Plus members, or when no campaign can show)' })
  async forMoments(@CurrentAuth() auth: AuthContext | null, @Req() req: AppRequest) {
    if (auth && await adFree(this.prisma, auth)) return { ad: null };
    const now = new Date();
    const { country, city } = await this.viewerPlace(auth, req);
    // Only campaigns not aimed at particular videos, Spaces or topics: the Moments feed is shared by every creator (paid from a pool).
    const candidates = await this.prisma.campaign.findMany({
      where: { status: 'ACTIVE', startDate: { lte: now }, targetVideoIds: { isEmpty: true }, targetChannelIds: { isEmpty: true }, targetCategoryIds: { isEmpty: true }, AND: [
        city ? { OR: [{ targetCities: { isEmpty: true } }, { targetCities: { has: city } }] } : { targetCities: { isEmpty: true } },
        { OR: [{ endDate: { gt: now } }, { deliverUntil: { gt: now } }] },
        // A viewer whose country is unknown (no profile country, no country header) is not kept from country-targeted ads.
        country ? { OR: [{ targetCountries: { isEmpty: true } }, { targetCountries: { has: country } }] } : {},
      ] },
      include: { advertiser: true }, take: 50,
    });
    const ads = await this.prisma.video.findMany({ where: { id: { in: candidates.map((c) => c.videoId!).filter(Boolean) }, ...LINKED_VIDEO, mediaLocation: 'PUBLIC' }, include: AD_CHANNEL });
    const byId = new Map(ads.map((a) => [a.id, a]));
    const today = await this.redis.peek(candidates.map((c) => adDayKey(c.id, now)));
    const usable = candidates.filter((c, i) => { const l = adViewLimits(c); return running(c, now) && (!l || today[i] < l.perDay) && c.videoId && byId.has(c.videoId); });
    const c = usable[Math.floor(Math.random() * usable.length)];
    if (!c) return { ad: null };
    const a = byId.get(c.videoId!)!;
    return { ad: { campaignId: c.id, headline: c.headline, businessName: c.advertiser.businessName, advertiser: advertiserCard(c.advertiser, a.channel), action: c.action, destinationUrl: c.destinationUrl || null, phone: c.phone, playbackUrl: this.urls.playback(a), thumbnailUrl: this.urls.publicThumb(a), durationSeconds: a.durationSeconds, skipAfterSeconds: SKIP_AFTER_SECONDS } };
  }

  @Post('ads/impressions')
  @ApiOperation({ summary: 'An ad started playing (counted once per viewer, campaign and video every 30 minutes)' })
  async impression(@Body() body: ImpressionDto, @CurrentAuth() auth: AuthContext | null, @Req() req: AppRequest) {
    const who = auth?.user.id ?? clientIp(req) ?? 'unknown';
    await this.limits.consume(`ads:imp:${who}`, 120, 86_400, 'Too many ads today.');
    if (auth && await adFree(this.prisma, auth)) return { impressionId: null };
    const moments = body.placement === 'MOMENTS';
    const c = await this.prisma.campaign.findUnique({ where: { id: body.campaignId } });
    const v = await this.prisma.video.findFirst({ where: { id: body.videoId, ...LINKED_VIDEO, isShort: moments, isAd: false }, include: { channel: { include: { eligibility: true, user: true } } } });
    const now = new Date();
    if (!c || !v || c.videoId === v.id || !running(c, now)) return { impressionId: null };
    if (moments) {
      // Between Moments: any public Moment; untargeted campaigns only. Creators are paid from the Moments pool.
      if (v.visibility !== 'PUBLIC' || c.targetVideoIds.length || c.targetChannelIds.length) return { impressionId: null };
    } else {
      // Before any video (monetised or not: BillingService.adDayShares pays only monetised hosts).
      if ((c.targetVideoIds.length || c.targetChannelIds.length) &&
          (v.visibility !== 'PUBLIC' || (!c.targetVideoIds.includes(v.id) && !c.targetChannelIds.includes(v.channelId)))) return { impressionId: null };
    }
    const { country, city } = await this.viewerPlace(auth, req);
    if (c.targetCountries.length && country && !c.targetCountries.includes(country)) return { impressionId: null };
    if (c.targetCities.length && (!city || !c.targetCities.includes(city))) return { impressionId: null };
    if (c.targetCategoryIds.length && (moments || !v.categoryId || !c.targetCategoryIds.includes(v.categoryId))) return { impressionId: null };
    // Once per viewer and campaign every 30 minutes: per video before videos, across the whole feed between Moments.
    const { count } = await this.redis.hit(`ads:seen:${who}:${c.id}:${moments ? 'moments' : v.id}`, 1800);
    if (count > 1) return { impressionId: null };
    // Pacing: a campaign priced per 1,000 views gets at most its share of views each day (counted when watched).
    const limits = adViewLimits(c);
    if (limits && (await this.redis.peek([adDayKey(c.id, now)]))[0] >= limits.perDay) return { impressionId: null };
    // Recorded now, counted and charged only once watched (POST ads/impressions/:id/events with VIEW or COMPLETE).
    const imp = await this.prisma.adImpression.create({ data: { campaignId: c.id, videoId: v.id, placement: moments ? 'MOMENTS' : 'PRE_ROLL', viewerCountry: country, watchedDurationMs: 0, currency: c.currency, costChargedCents: 0, creatorShareCents: 0, platformShareCents: 0, reinvestShareCents: 0 } });
    return { impressionId: imp.id };
  }

  @Post('ads/impressions/:id/events')
  @HttpCode(200)
  @ApiOperation({ summary: 'How an ad went: watched 5 seconds (VIEW: the view counts and is charged), watched to the end, skipped, or the viewer tapped its button' })
  async event(@Param('id', ParseUUIDPipe) id: string, @Body() body: AdEventDto) {
    const imp = await this.prisma.adImpression.findUnique({ where: { id }, include: { events: { select: { eventType: true } }, campaign: { select: { id: true, cpmRateCents: true, budgetAmountCents: true, days: true, videoId: true } } } });
    if (!imp || Date.now() - imp.createdAt.getTime() > 3600_000 || imp.events.some((e) => e.eventType === body.type)) return { ok: true };
    // The view counts once the ad played 5 seconds (or to the end of a shorter ad). A tap counts it too: the viewer saw it.
    const ad = imp.campaign.videoId ? await this.prisma.video.findUnique({ where: { id: imp.campaign.videoId }, select: { durationSeconds: true } }) : null;
    const watched = body.type === 'COMPLETE' || body.type === 'CLICK' || body.ms >= countedAfterMs(ad?.durationSeconds ?? 5);
    const counted = imp.counted || (watched && await this.count(imp.id, imp.campaign));
    await this.prisma.$transaction([
      this.prisma.adEvent.create({ data: { impressionId: id, eventType: body.type, timestampMs: body.ms } }),
      this.prisma.adImpression.update({ where: { id }, data: { watchedDurationMs: Math.max(imp.watchedDurationMs, body.type === 'CLICK' ? imp.watchedDurationMs : body.ms), completed: imp.completed || body.type === 'COMPLETE' } }),
      // Taps are results only on views that counted.
      ...(body.type === 'CLICK' && counted ? [this.prisma.campaign.update({ where: { id: imp.campaignId }, data: { clicksCount: { increment: 1 } } })] : []),
    ]);
    return { ok: true, counted };
  }

  /** Counts and charges a watched view, never over the budget (another server may count at the same time). */
  private async count(impressionId: string, c: Pick<Campaign, 'id' | 'cpmRateCents' | 'budgetAmountCents' | 'days'>) {
    return this.prisma.$transaction(async (tx) => {
      // Only once per view, even when two events arrive together.
      const marked = await tx.adImpression.updateMany({ where: { id: impressionId, counted: false }, data: { counted: true } });
      if (!marked.count) return false;
      const charged = await tx.$executeRaw`
        UPDATE "Campaign" SET "impressionsCount" = "impressionsCount" + 1, "spentAmountCents" = (("impressionsCount" + 1) * "cpmRateCents") / 1000, "updatedAt" = now()
        WHERE "id" = ${c.id} AND ("cpmRateCents" = 0 OR ("impressionsCount" + 1) * "cpmRateCents" <= "budgetAmountCents" * 1000)`;
      if (!charged) throw new NotCounted();
      if (adViewLimits(c)) await this.redis.hit(adDayKey(c.id, new Date()), 2 * 86_400);
      return true;
    }).catch((e) => { if (e instanceof NotCounted) return false; throw e; });
  }
}
