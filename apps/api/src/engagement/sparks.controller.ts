import { Body, Controller, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiOperation, ApiProperty, ApiTags } from '@nestjs/swagger';
import { IsInt, Max, Min } from 'class-validator';
import { PrismaService } from '../database/prisma.service';
import { RateLimitService } from '../common/rate-limit.service';
import { CurrentAuth, RequireAuth } from '../common/auth.guard';
import type { AuthContext } from '../common/request';
import { APP_CONFIG, type AppConfig } from '../config/config';
import { watchable } from './access';
import { giveSparks, sparkBalance } from './sparks';
import { publish, room } from '../realtime/publish';

class SendSparksDto { @ApiProperty({ minimum: 1, maximum: 100 }) @IsInt() @Min(1) @Max(100) amount!: number }

/** Sparks: the month's allowance, and sending more than one to a video (engagement/sparks.ts). */
@ApiTags('engagement')
@Controller()
@RequireAuth()
export class SparksController {
  constructor(private readonly prisma: PrismaService, private readonly limits: RateLimitService, @Inject(APP_CONFIG) private readonly config: AppConfig) {}

  @Get('me/sparks')
  @ApiOperation({ summary: 'My Sparks this month: allowance, used, left, when they renew, and the most I can give one Space' })
  async mine(@CurrentAuth() auth: AuthContext) {
    return { ...(await sparkBalance(this.prisma, auth.user, this.config.sparks)), perSpace: this.config.sparks.perCreator };
  }

  @Post('videos/:id/sparks')
  @HttpCode(200)
  @ApiOperation({ summary: 'Send Sparks to a video: fewer are sent when the month\'s Sparks or the limit for this Space run out' })
  async send(@Param('id', ParseUUIDPipe) id: string, @Body() body: SendSparksDto, @CurrentAuth() auth: AuthContext) {
    await this.limits.consume(`sparks:${auth.user.id}`, 120, 3600);
    await watchable(this.prisma, id, auth);
    const video = await this.prisma.video.findUnique({ where: { id }, select: { channelId: true, channel: { select: { userId: true } } } });
    if (!video) throw new NotFoundException('Video not found.');
    const r = await this.prisma.$transaction((tx) => giveSparks(tx, auth.user, { id, channelId: video.channelId, ownerId: video.channel.userId }, body.amount, this.config.sparks));
    if (r.given) publish(room.video(id), 'sparks', { given: r.given });
    return { ...r, perSpace: this.config.sparks.perCreator };
  }
}
