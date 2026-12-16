import { BadRequestException, Body, Controller, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Post, Req, Res } from '@nestjs/common';
import { ApiOperation, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { ArrayMaxSize, IsArray, IsInt, IsNumber, IsOptional, IsString, IsUUID, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import type { Response } from 'express';
import { createHash } from 'node:crypto';
import { PrismaService } from '../database/prisma.service';
import { RedisService } from '../database/redis.service';
import { RateLimitService } from '../common/rate-limit.service';
import { CurrentAuth } from '../common/auth.guard';
import { clientIp, userAgent, type AppRequest, type AuthContext } from '../common/request';
import { mediaPrefix } from '../media/keys';
import { STORAGE } from '../media/queue';
import type { Storage } from '../media/storage';
import { ViewCounter, pendingViews } from '../media/views';
import { isMember } from '../billing/billing';
import { publish, room } from '../realtime/publish';
import { ReachCounter, SOURCES, REASONS, MAX_POSITION, attribution } from '../media/sources';
import { invalidReason, isAutomated, playTicket, readTicket, spendTicket, ticketHolder } from '../media/view-quality';
import { APP_CONFIG, type AppConfig } from '../config/config';
import type Redis from 'ioredis';
import { MediaUrls } from './media-urls';
import { hasPlus } from '../billing/billing';
import { hotViewable, membersOnly } from '../engagement/hot-video';

/** Who is watching, for counting: the account, or a hash of address and browser for visitors. */
const viewerKey = (auth: AuthContext | null, req: AppRequest) => auth ? `u:${auth.user.id}` : `a:${createHash('sha256').update(`${clientIp(req) ?? 'unknown'}|${userAgent(req) ?? ''}`).digest('hex').slice(0, 32)}`;

class ViewDto { @ApiProperty({ description: 'Seconds actually watched' }) @IsNumber() @Min(0) @Max(86_400) watchedSeconds!: number }
class CountViewDto extends ViewDto {
  @ApiPropertyOptional({ description: 'The play ticket from POST /videos/:id/play (required: views without one do not count)' }) @IsOptional() @IsString() @MaxLength(80) ticket?: string;
  @ApiPropertyOptional({ description: 'Where the viewer found the video (traffic source)', enum: SOURCES }) @IsOptional() @IsString() @MaxLength(20) source?: string;
  @ApiPropertyOptional({ description: 'Why "For you" showed it', enum: REASONS }) @IsOptional() @IsString() @MaxLength(20) reason?: string;
  @ApiPropertyOptional({ description: '1-based place of the card in its list' }) @IsOptional() @IsInt() @Min(0) @Max(10_000) position?: number;
}

class ImpressionDto {
  @ApiProperty() @IsUUID() videoId!: string;
  @ApiProperty({ enum: SOURCES }) @IsString() @MaxLength(20) source!: string;
  @ApiPropertyOptional({ enum: REASONS }) @IsOptional() @IsString() @MaxLength(20) reason?: string;
  @ApiPropertyOptional({ description: `1-based place in the list (counted together after ${MAX_POSITION})` }) @IsOptional() @IsInt() @Min(0) @Max(10_000) position?: number;
}
class ImpressionsDto {
  @ApiProperty({ type: [ImpressionDto], description: 'Cards at least half on screen for at least a second, up to 50' })
  @IsArray() @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => ImpressionDto) items!: ImpressionDto[];
}

@ApiTags('playback')
@Controller('videos')
export class PlaybackController {
  private readonly views: ViewCounter;
  private readonly reach: ReachCounter;
  private readonly redis: Redis | null;
  constructor(private readonly prisma: PrismaService, redis: RedisService, private readonly limits: RateLimitService, private readonly urls: MediaUrls, @Inject(STORAGE) private readonly storage: Storage,
    @Inject(APP_CONFIG) private readonly config: AppConfig) {
    this.views = new ViewCounter(prisma, redis.client);
    this.reach = new ReachCounter(prisma, redis.client);
    this.redis = redis.client;
  }

  private async viewable(id: string, auth: AuthContext | null) {
    const v = await this.prisma.video.findUnique({ where: { id }, include: { channel: { select: { userId: true } } } });
    if (!v || v.status !== 'READY' || !v.hlsMasterKey) throw new NotFoundException('This video is not available.');
    if ((v.visibility === 'PRIVATE' || v.reviewHoldAt || !v.safetyCheckedAt) && v.channel.userId !== auth?.user.id) throw new NotFoundException('This video is not available.');
    if (v.membersOnly && v.channel.userId !== auth?.user.id && !(await isMember(this.prisma, auth?.user.id, v.channelId))) throw membersOnly();
    return v;
  }

  @Get(':id/hls/:a')
  @ApiOperation({ summary: 'Master playlist through the API (private media, or while media is moving)' })
  master(@Param('id', ParseUUIDPipe) id: string, @Param('a') a: string, @CurrentAuth() auth: AuthContext | null, @Res() res: Response) {
    return this.playlist(id, a, auth, res);
  }

  @Get(':id/hls/:a/:b')
  @ApiOperation({ summary: 'Variant playlist with short-lived signed segment links' })
  variant(@Param('id', ParseUUIDPipe) id: string, @Param('a') a: string, @Param('b') b: string, @CurrentAuth() auth: AuthContext | null, @Res() res: Response) {
    return this.playlist(id, `${a}/${b}`, auth, res);
  }

  private async playlist(id: string, path: string, auth: AuthContext | null, res: Response) {
    if (!/^(master(-full)?\.m3u8|((av1-)?\d{3,4}p|audio(-low)?)\/index\.m3u8)$/.test(path)) throw new NotFoundException();
    const v = await this.viewable(id, auth);
    // Every quality is for Premium members and the owner; everyone else gets the limited master playlist.
    if (path === 'master-full.m3u8' && v.channel.userId !== auth?.user.id && !(auth && await hasPlus(this.prisma, auth.user))) throw new NotFoundException();
    const prefix = mediaPrefix(id, v.mediaLocation);
    const text = await this.storage.getText(`${prefix}hls/${path}`);
    if (text === null) throw new NotFoundException('This video is not available.');
    let body = text;
    if (!path.startsWith('master')) {
      const dir = `hls/${path.split('/')[0]}/`;
      const link = (file: string) => this.urls.file(v, dir + file);
      const lines = await Promise.all(text.split('\n').map(async (line) => {
        if (/^#EXT-X-MAP:URI="([^"]+)"/.test(line)) { const f = /URI="([^"]+)"/.exec(line)![1]; return line.replace(f, await link(f)); }
        return line && !line.startsWith('#') && /^[\w.-]+$/.test(line) ? link(line) : line;
      }));
      body = lines.join('\n');
    }
    res.setHeader('Content-Type', 'application/vnd.apple.mpegurl');
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(body);
  }

  @Get(':id/poster')
  @ApiOperation({ summary: 'The picture of a members-only video (its media is private), for its card on the Space page' })
  async poster(@Param('id', ParseUUIDPipe) id: string, @Res() res: Response) {
    const v = await this.prisma.video.findUnique({ where: { id }, select: { id: true, membersOnly: true, status: true, visibility: true, takenDownAt: true, reviewHoldAt: true, safetyCheckedAt: true, mediaLocation: true, thumbnailKey: true, thumbnailSmallKey: true } });
    if (!v?.membersOnly || v.status !== 'READY' || v.visibility === 'PRIVATE' || v.takenDownAt || v.reviewHoldAt || !v.safetyCheckedAt || !v.thumbnailKey) throw new NotFoundException();
    res.setHeader('Cache-Control', 'private, max-age=1800');
    res.redirect(302, await this.urls.file(v, v.thumbnailSmallKey ?? v.thumbnailKey));
  }

  @Get(':id/captions/:file')
  @ApiOperation({ summary: 'Captions in one language as WebVTT (file name is <language>.vtt)' })
  async captions(@Param('id', ParseUUIDPipe) id: string, @Param('file') file: string, @CurrentAuth() auth: AuthContext | null, @Res() res: Response) {
    const m = /^([a-z]{2,3})\.vtt$/.exec(file);
    if (!m) throw new NotFoundException();
    const v = await this.viewable(id, auth);
    const c = await this.prisma.caption.findUnique({ where: { videoId_language: { videoId: id, language: m[1] } } });
    const text = c ? await this.storage.getText(mediaPrefix(id, v.mediaLocation) + c.key) : null;
    if (text === null) throw new NotFoundException('No captions in that language.');
    res.setHeader('Content-Type', 'text/vtt; charset=utf-8');
    res.setHeader('Cache-Control', v.visibility === 'PRIVATE' ? 'private, no-store' : 'public, max-age=300');
    res.send(text);
  }

  @Get(':id/storyboard.vtt')
  @ApiOperation({ summary: 'Seek-bar previews as WebVTT: each cue is a time range and the part of the sprite sheet (#xywh) to show' })
  async storyboard(@Param('id', ParseUUIDPipe) id: string, @CurrentAuth() auth: AuthContext | null, @Res() res: Response) {
    const v = await this.viewable(id, auth);
    const sb = v.storyboard as { key: string; interval: number; count: number; cols: number; width: number; height: number } | null;
    if (!sb?.key) throw new NotFoundException('This video has no previews.');
    const sheet = await this.urls.file(v, sb.key);
    const t = (s: number) => new Date(Math.min(s, 359_999) * 1000).toISOString().slice(11, 23);
    const cues: string[] = ['WEBVTT', ''];
    for (let i = 0; i < sb.count; i++) {
      const start = i * sb.interval;
      if (start >= (v.durationSeconds || Infinity)) break;
      const end = Math.min((i + 1) * sb.interval, v.durationSeconds || (i + 1) * sb.interval);
      cues.push(`${t(start)} --> ${t(end)}`, `${sheet}#xywh=${(i % sb.cols) * sb.width},${Math.floor(i / sb.cols) * sb.height},${sb.width},${sb.height}`, '');
    }
    res.setHeader('Content-Type', 'text/vtt; charset=utf-8');
    // Private sheets are signed links that expire: never cache those for long.
    res.setHeader('Cache-Control', v.mediaLocation === 'PUBLIC' ? 'public, max-age=300' : 'private, no-store');
    res.send(cues.join('\n'));
  }

  @Post(':id/play')
  @HttpCode(200)
  @ApiOperation({ summary: 'Playback started: a signed play ticket, needed for the view to count (media/view-quality.ts)' })
  async play(@Param('id', ParseUUIDPipe) id: string, @CurrentAuth() auth: AuthContext | null, @Req() req: AppRequest) {
    // Generous per address: many people in Rwanda share one address through their mobile operator.
    await this.limits.consume(`play:${clientIp(req) ?? 'unknown'}`, 3000, 3600);
    const v = await hotViewable(this.prisma, id, auth);
    // `viewed`: this viewer's view was already counted (6 hours): a player coming back (resuming, rewatching the end)
    // reports watch time from the first second instead of waiting 30 seconds for a view that will not count again.
    return { ticket: playTicket(this.config.sessionSecret, id, ticketHolder(auth?.user.id ?? null, userAgent(req) ?? null)), viewed: !v.isShort && await this.views.hasView(id, viewerKey(auth, req)) };
  }

  @Post(':id/views')
  @HttpCode(200)
  @ApiOperation({ summary: 'Count a view (sent by the player after real watching, with its play ticket); once per viewer per 6 hours' })
  async view(@Param('id', ParseUUIDPipe) id: string, @Body() body: CountViewDto, @CurrentAuth() auth: AuthContext | null, @Req() req: AppRequest) {
    const ip = clientIp(req) ?? 'unknown';
    await this.limits.consume(`views:${ip}`, 600, 3600);
    const v = await hotViewable(this.prisma, id, auth);
    if (v.ownerId === auth?.user.id) return { counted: false };
    // Moments count like TikTok: a view as soon as playback starts, and every replay (loop) is a new view, at most
    // `momentLoopsPerDay` per viewer and Moment a day. Long videos: after 30 s (or half of a shorter video), once per 6 hours.
    const minimum = v.isShort ? 0 : Math.min(30, v.durationSeconds * 0.5);
    if (body.watchedSeconds + 0.5 < minimum) throw new BadRequestException('Not watched long enough to count.');
    let watched = Math.min(body.watchedSeconds, v.durationSeconds + 5);
    let invalid: string | null = null;
    if (this.config.views.checks === 'full') {
      // A genuine, unused ticket for this video and viewer, issued at least the minimum watching time ago (server clock).
      const t = readTicket(this.config.sessionSecret, body.ticket, id, ticketHolder(auth?.user.id ?? null, userAgent(req) ?? null));
      if (!t) return { counted: false, reason: 'ticket' };
      const elapsed = (Date.now() - t.issuedAt) / 1000;
      if (elapsed * 2 + 2 < minimum) return { counted: false, reason: 'too-soon' };
      if (!(await spendTicket(this.redis, t.nonce))) return { counted: false, reason: 'ticket-used' };
      watched = Math.min(watched, elapsed * 2 + 2); // at most double speed since playback started
      invalid = await invalidReason(this.redis, { videoId: id, userId: auth?.user.id ?? null, ip: clientIp(req) ?? null, userAgent: userAgent(req) ?? null }, this.config.views);
    }
    const viewer = viewerKey(auth, req);
    // Watch time of Plus, Family and Premium members shares their subscription money with creators.
    const plus = !!auth && await hasPlus(this.prisma, auth.user);
    if (v.isShort && !invalid && !(await this.loopAllowed(id, viewer))) return { counted: false, reason: 'duplicate' };
    // A Moment's next view: one loop later (a replay cannot finish sooner), so replays count and refreshes do not.
    const dedupe = v.isShort ? Math.max(2, Math.floor(v.durationSeconds * 0.8)) : undefined;
    const counted = await this.views.record(id, viewer, watched, plus, invalid, dedupe);
    // Players that do not send a source (older apps) are left out: Creator Hub shows those views as "other".
    if (counted && body.source) await this.reach.view(id, viewer, attribution(body), watched);
    if (invalid) return { counted: false, reason: 'invalid' };
    if (!counted) return { counted, reason: 'duplicate' };
    // Live: everyone on the watch page sees the count go up now, not after the next write to the database.
    const viewCount = await this.liveViews(id);
    if (viewCount !== null) publish(room.video(id), 'views', { viewCount });
    return { counted, ...(viewCount !== null ? { viewCount } : {}) };
  }

  /** Replays of one Moment by one viewer that count a day (a bound, so a Moment left looping all night does not count thousands). */
  private readonly localLoops = new Map<string, number>();
  private async loopAllowed(id: string, viewer: string): Promise<boolean> {
    const key = `fm:loops:${id}:${viewer}:${new Date().toISOString().slice(0, 10)}`;
    if (!this.redis) {
      if (this.localLoops.size > 50_000) this.localLoops.clear();
      const n = (this.localLoops.get(key) ?? 0) + 1; this.localLoops.set(key, n);
      return n <= this.config.views.momentLoopsPerDay;
    }
    const r = await this.redis.multi().incr(key).expire(key, 2 * 86_400).exec();
    return Number(r?.[0]?.[1] ?? 0) <= this.config.views.momentLoopsPerDay;
  }

  /** The stored count plus views counted since the last write (media/views.ts). */
  private async liveViews(id: string): Promise<string | null> {
    const [row, pending] = await Promise.all([this.prisma.video.findUnique({ where: { id }, select: { viewCount: true } }), pendingViews(this.redis, id)]);
    return row ? (row.viewCount + BigInt(pending)).toString() : null;
  }

  @Post(':id/watch')
  @HttpCode(200)
  @ApiOperation({ summary: 'Watch-time heartbeat after the view was counted: seconds played since the last report (checked against real time)' })
  async watch(@Param('id', ParseUUIDPipe) id: string, @Body() body: ViewDto, @CurrentAuth() auth: AuthContext | null, @Req() req: AppRequest) {
    await this.limits.consume(`watch:${clientIp(req) ?? 'unknown'}`, 1200, 3600);
    const v = await hotViewable(this.prisma, id, auth);
    if (v.ownerId === auth?.user.id) return { seconds: 0 };
    const plus = !!auth && await hasPlus(this.prisma, auth.user);
    const viewer = viewerKey(auth, req);
    const seconds = await this.views.addWatch(id, viewer, body.watchedSeconds, v.durationSeconds, plus);
    if (seconds) await this.reach.watch(id, viewer, seconds);
    return { seconds };
  }

  @Post('impressions')
  @HttpCode(200)
  @ApiOperation({ summary: 'Video cards a viewer saw (at least half on screen for at least a second): impressions for YouTube-style reach and click-through rate' })
  async impressions(@Body() body: ImpressionsDto, @CurrentAuth() auth: AuthContext | null, @Req() req: AppRequest) {
    await this.limits.consume(`impressions:${clientIp(req) ?? 'unknown'}`, 3000, 3600);
    // Bots and scripts see pages too: their impressions would lower every creator's click-through rate.
    if (isAutomated(userAgent(req) ?? null, this.config.views.allowAutomated)) return { counted: 0 };
    return { counted: await this.reach.impressions(viewerKey(auth, req), body.items) };
  }
}
