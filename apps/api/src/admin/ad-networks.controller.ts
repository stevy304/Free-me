import { BadRequestException, Body, Controller, Get, HttpCode, Inject, Post, Put, Req, Res } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { AuditService } from '../common/audit.service';
import { CurrentAuth, RequireAuth } from '../common/auth.guard';
import { clientIp, type AppRequest, type AuthContext } from '../common/request';
import { APP_CONFIG, type AppConfig } from '../config/config';
import { PrismaService } from '../database/prisma.service';
import { RedisService } from '../database/redis.service';
import { AD_NETWORK_KEEP_SECONDS, adNetworkDayKey, adNetworkProblems, adNetworks, PRESET_IDS, PRESETS, saveAdNetworks, type AdFormat, type AdNetwork, type PresetId } from '../settings/ad-networks';

const DAYS = 30;
const lines = (v: unknown): string[] | null => {
  const raw = Array.isArray(v) ? v : typeof v === 'string' ? v.split('\n') : null;
  return raw && raw.map((l) => String(l).trim()).filter((l) => l && !l.startsWith('#'));
};

/**
 * Administration → Ad networks: the video and audio networks that fill ad slots no local business takes, in order,
 * with ads.txt and app-ads.txt; and the public pieces the player and the web app need.
 */
@ApiTags('ads')
@Controller()
export class AdNetworksController {
  constructor(private readonly prisma: PrismaService, private readonly redis: RedisService, private readonly audit: AuditService, @Inject(APP_CONFIG) private readonly config: AppConfig) {}

  /** Settings, the network types to choose from, and the ads each network started per day for 30 days with what that should earn. */
  private async view() {
    const n = await adNetworks(this.prisma, this.config);
    const days = Array.from({ length: DAYS }, (_, i) => new Date(Date.now() - (DAYS - 1 - i) * 86_400_000));
    const counts = await this.redis.peek(n.networks.flatMap((net) => days.map((d) => adNetworkDayKey(net.id, d))));
    return {
      networks: n.networks.map((net, k) => {
        const daily = counts.slice(k * DAYS, (k + 1) * DAYS);
        const started = daily.reduce((a, b) => a + b, 0);
        return { ...net, started, estimatedUsdCents: Math.round(started * net.ecpmUsdCents / 1000), daily };
      }),
      adsTxt: n.adsTxt, appAdsTxt: n.appAdsTxt,
      days: days.map((d) => d.toISOString().slice(0, 10)),
      presets: PRESET_IDS.map((id) => { const p = PRESETS[id]; return { id, name: p.name, formats: p.formats, ecpmUsdCents: p.ecpmUsdCents, signUp: p.signUp, howToTag: p.howToTag, payout: p.payout, googleOnly: !!p.hosts }; }),
    };
  }

  @Get('admin/ad-networks')
  @RequireAuth('ADMIN')
  @ApiOperation({ summary: 'Video and audio ad networks, ads.txt, and the ads each network started in the last 30 days' })
  get() { return this.view(); }

  @Put('admin/ad-networks')
  @RequireAuth('ADMIN')
  @ApiOperation({ summary: 'Save the networks (the whole ordered list), ads.txt and app-ads.txt' })
  async save(@Body() body: Record<string, unknown>, @CurrentAuth() auth: AuthContext, @Req() req: AppRequest) {
    const cur = await adNetworks(this.prisma, this.config);
    if (body.networks !== undefined && !Array.isArray(body.networks)) throw new BadRequestException('networks: a list.');
    const networks: AdNetwork[] = body.networks === undefined ? cur.networks : (body.networks as Record<string, unknown>[]).map((x) => ({
      id: String(x?.id ?? '').trim().toLowerCase(),
      preset: String(x?.preset ?? '') as PresetId,
      name: String(x?.name ?? '').trim().slice(0, 41),
      format: (x?.format === 'audio' ? 'audio' : 'video') as AdFormat,
      url: String(x?.url ?? '').trim().slice(0, 2000),
      ecpmUsdCents: Number(x?.ecpmUsdCents),
      enabled: x?.enabled !== false,
    }));
    const adsTxt = body.adsTxt === undefined ? cur.adsTxt : lines(body.adsTxt);
    const appAdsTxt = body.appAdsTxt === undefined ? cur.appAdsTxt : lines(body.appAdsTxt);
    if (!adsTxt || !appAdsTxt) throw new BadRequestException('ads.txt and app-ads.txt: one line per entry.');
    const problems = adNetworkProblems({ networks, adsTxt, appAdsTxt });
    if (problems.length) throw new BadRequestException(problems.join(' '));
    await saveAdNetworks(this.prisma, { networks, adsTxt, appAdsTxt }, auth.user.id);
    await this.audit.record({ userId: auth.user.id, action: 'AD_NETWORKS_SAVED', entityType: 'AppSetting', entityId: 'ads:networks', req,
      details: { networks: networks.map((n) => `${n.name} (${n.format}${n.enabled ? '' : ', off'})`), adsTxtLines: adsTxt.length, appAdsTxtLines: appAdsTxt.length } });
    return this.view();
  }

  @Get('ads/web-config')
  @ApiOperation({ summary: 'ads.txt, app-ads.txt and the AdSense banner settings (public: they appear on the site anyway)' })
  async webConfig(@Res({ passthrough: true }) res: Response) {
    const n = await adNetworks(this.prisma, this.config);
    res.setHeader('Cache-Control', 'public, max-age=60');
    const banner = !!(n.adsenseClient && n.adsenseSlotWatch);
    return { adsenseClient: banner ? n.adsenseClient : null, adsenseSlotWatch: banner ? n.adsenseSlotWatch : null, adsTxt: n.adsTxt, appAdsTxt: n.appAdsTxt };
  }

  @Post('ads/network-started')
  @HttpCode(204)
  @ApiOperation({ summary: 'The player says a network ad started (counted per day, for the earnings estimate only)' })
  async started(@Body() body: { network?: unknown }, @Req() req: AppRequest) {
    const id = typeof body?.network === 'string' ? body.network : '';
    const n = await adNetworks(this.prisma, this.config);
    if (!n.networks.some((x) => x.id === id)) throw new BadRequestException('Unknown ad network.');
    // A page starts at most a few ads a minute: more from one address are not counted (no error: nothing to learn).
    const { count } = await this.redis.hit(`adnetip:${clientIp(req)}`, 60);
    if (count > 6) return;
    await this.redis.hit(adNetworkDayKey(id, new Date()), AD_NETWORK_KEEP_SECONDS);
  }
}
