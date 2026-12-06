import { createHash, randomBytes } from 'node:crypto';
import { BadRequestException, Body, ConflictException, Controller, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Post, Query, Req } from '@nestjs/common';
import { ApiOperation, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { IsEmail, IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';
import type { CreatorApplication, Role } from '@prisma/client';
import { isCountryCode } from '@getplay/shared';
import { APP_CONFIG, type AppConfig } from '../config/config';
import { PrismaService } from '../database/prisma.service';
import { AuditService } from '../common/audit.service';
import { RateLimitService } from '../common/rate-limit.service';
import { CurrentAuth, RequireAuth, hasRole } from '../common/auth.guard';
import type { AppRequest, AuthContext } from '../common/request';
import { authChanged } from '../auth/session-cache';

class ApplyDto {
  @ApiProperty({ example: 'I make cooking videos in Kinyarwanda.' }) @IsString() @MinLength(20) @MaxLength(1000) about!: string;
  @ApiPropertyOptional({ description: 'Where we can see your work (links, one per line)' }) @IsOptional() @IsString() @MaxLength(1000) links?: string;
  @ApiPropertyOptional({ example: 'RW' }) @IsOptional() @IsString() @MaxLength(2) country?: string;
}
class RedeemDto { @ApiProperty({ example: 'FM-ABCD-EFGH-JKLM' }) @IsString() @Matches(/^[A-Za-z0-9-]{8,40}$/) code!: string }
class ReviewDto {
  @ApiProperty({ enum: ['APPROVED', 'REJECTED'] }) @IsIn(['APPROVED', 'REJECTED']) decision!: 'APPROVED' | 'REJECTED';
  @ApiPropertyOptional({ description: 'Shown to the applicant (required when rejecting)' }) @IsOptional() @IsString() @MaxLength(500) note?: string;
}
class InviteDto {
  @ApiPropertyOptional({ description: 'Only this address can use the code' }) @IsOptional() @IsEmail() @MaxLength(254) email?: string;
  @ApiPropertyOptional({ description: 'For your own records, e.g. who this is for' }) @IsOptional() @IsString() @MaxLength(200) note?: string;
  @ApiPropertyOptional({ example: 14 }) @IsOptional() @IsInt() @Min(1) @Max(90) days?: number;
}

const hashCode = (code: string) => createHash('sha256').update(code.trim().toUpperCase()).digest('hex');
/** "FM-XXXX-XXXX-XXXX" from letters and digits that cannot be mistaken for each other. */
function newCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = randomBytes(12);
  const part = (i: number) => Array.from({ length: 4 }, (_, k) => alphabet[bytes[i * 4 + k] % alphabet.length]).join('');
  return `FM-${part(0)}-${part(1)}-${part(2)}`;
}

const view = (a: CreatorApplication | null) => a && ({ id: a.id, status: a.status, about: a.about, links: a.links, country: a.country, reviewNote: a.reviewNote, reviewedAt: a.reviewedAt, createdAt: a.createdAt });

/** Gives the account the CREATOR role (uploading) and makes sure its sessions notice at once. */
async function grantCreator(prisma: PrismaService, userId: string, roles: Role[]) {
  if (!roles.includes('CREATOR')) await prisma.user.update({ where: { id: userId }, data: { roles: { set: [...roles, 'CREATOR'] } } });
  authChanged(userId);
}

@ApiTags('creators')
@Controller('creators')
export class CreatorsController {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService, private readonly limits: RateLimitService, @Inject(APP_CONFIG) private readonly config: AppConfig) {}

  @Get('application')
  @RequireAuth()
  @ApiOperation({ summary: 'Can I upload yet? My application, and whether approval is needed' })
  async mine(@CurrentAuth() auth: AuthContext) {
    const a = await this.prisma.creatorApplication.findUnique({ where: { userId: auth.user.id } });
    return { approvalRequired: this.config.creatorApprovalRequired, canUpload: hasRole(auth.user.roles, 'CREATOR'), application: view(a) };
  }

  @Post('application')
  @RequireAuth()
  @ApiOperation({ summary: 'Ask to upload videos; an administrator reviews it' })
  async apply(@CurrentAuth() auth: AuthContext, @Body() body: ApplyDto, @Req() req: AppRequest) {
    await this.limits.consume(`creator:apply:${auth.user.id}`, 5, 86_400, 'You sent several applications today. Try again tomorrow.');
    if (hasRole(auth.user.roles, 'CREATOR')) throw new ConflictException('You can already upload videos.');
    if (body.country && !isCountryCode(body.country)) throw new BadRequestException('Choose a country from the list.');
    const current = await this.prisma.creatorApplication.findUnique({ where: { userId: auth.user.id } });
    if (current?.status === 'PENDING') throw new ConflictException('Your application is waiting for review.');
    const data = { about: body.about.trim(), links: body.links?.trim() || null, country: body.country?.toUpperCase() ?? null, status: 'PENDING' as const, reviewNote: null, reviewedById: null, reviewedAt: null, inviteId: null };
    const a = await this.prisma.creatorApplication.upsert({ where: { userId: auth.user.id }, create: { userId: auth.user.id, ...data }, update: data });
    await this.audit.record({ userId: auth.user.id, action: 'CREATOR_APPLIED', entityType: 'CreatorApplication', entityId: a.id, req });
    return { application: view(a) };
  }

  @Post('redeem')
  @HttpCode(200)
  @RequireAuth()
  @ApiOperation({ summary: 'Join as a creator with an invitation code' })
  async redeem(@CurrentAuth() auth: AuthContext, @Body() body: RedeemDto, @Req() req: AppRequest) {
    // Few tries: the code is the secret.
    await this.limits.consume(`creator:redeem:${auth.user.id}`, 10, 3600, 'Too many tries. Please wait a little.');
    const invite = await this.prisma.creatorInvite.findUnique({ where: { codeHash: hashCode(body.code) } });
    const refused = 'This invitation code is not valid. It may have been used or may have expired.';
    if (!invite || invite.usedAt || invite.expiresAt.getTime() < Date.now()) throw new BadRequestException(refused);
    if (invite.email && invite.email.toLowerCase() !== auth.user.email.toLowerCase()) throw new BadRequestException(refused);
    // One winner when two people try the same code at the same moment.
    const claimed = await this.prisma.creatorInvite.updateMany({ where: { id: invite.id, usedAt: null }, data: { usedAt: new Date(), usedById: auth.user.id } });
    if (claimed.count !== 1) throw new BadRequestException(refused);
    await this.prisma.creatorApplication.upsert({
      where: { userId: auth.user.id },
      create: { userId: auth.user.id, about: 'Joined with an invitation.', status: 'APPROVED', inviteId: invite.id, reviewedById: invite.createdById, reviewedAt: new Date() },
      update: { status: 'APPROVED', inviteId: invite.id, reviewedById: invite.createdById, reviewedAt: new Date(), reviewNote: null },
    });
    await grantCreator(this.prisma, auth.user.id, auth.user.roles);
    await this.audit.record({ userId: auth.user.id, action: 'CREATOR_INVITE_USED', entityType: 'CreatorInvite', entityId: invite.id, req });
    return { canUpload: true };
  }
}

@ApiTags('admin')
@Controller('admin/creators')
@RequireAuth('ADMIN')
export class AdminCreatorsController {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  @Get('applications')
  @ApiOperation({ summary: 'Creator applications, oldest first (PENDING by default)' })
  async list(@Query('status') status?: string) {
    const s = ['PENDING', 'APPROVED', 'REJECTED'].includes(status ?? '') ? (status as 'PENDING' | 'APPROVED' | 'REJECTED') : 'PENDING';
    const rows = await this.prisma.creatorApplication.findMany({
      where: { status: s }, orderBy: { createdAt: 'asc' }, take: 100,
      include: { user: { select: { email: true, createdAt: true, profile: { select: { displayName: true } }, channel: { select: { handle: true, name: true } } } } },
    });
    return { applications: rows.map((a) => ({ ...view(a), user: { id: a.userId, email: a.user.email, displayName: a.user.profile?.displayName ?? null, channelHandle: a.user.channel?.handle ?? null, joinedAt: a.user.createdAt } })) };
  }

  @Post('applications/:id/review')
  @HttpCode(200)
  @ApiOperation({ summary: 'Approve (the person can upload at once) or reject, with a note they will see' })
  async review(@CurrentAuth() auth: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() body: ReviewDto, @Req() req: AppRequest) {
    const a = await this.prisma.creatorApplication.findUnique({ where: { id }, include: { user: { select: { roles: true } } } });
    if (!a) throw new NotFoundException('Application not found.');
    if (a.status !== 'PENDING') throw new ConflictException('This application was already reviewed.');
    const note = body.note?.trim() || null;
    if (body.decision === 'REJECTED' && !note) throw new BadRequestException('Tell the person why, so they can improve and apply again.');
    // The status check in the filter keeps two administrators from reviewing the same application twice.
    const done = await this.prisma.creatorApplication.updateMany({ where: { id, status: 'PENDING' }, data: { status: body.decision, reviewNote: note, reviewedById: auth.user.id, reviewedAt: new Date() } });
    if (done.count !== 1) throw new ConflictException('This application was already reviewed.');
    if (body.decision === 'APPROVED') await grantCreator(this.prisma, a.userId, a.user.roles);
    await this.audit.record({ userId: auth.user.id, action: body.decision === 'APPROVED' ? 'CREATOR_APPROVED' : 'CREATOR_REJECTED', entityType: 'CreatorApplication', entityId: id, req, details: { applicant: a.userId } });
    return { id, status: body.decision };
  }

  @Post('invites')
  @ApiOperation({ summary: 'Make an invitation code; it is shown only now' })
  async invite(@CurrentAuth() auth: AuthContext, @Body() body: InviteDto, @Req() req: AppRequest) {
    const code = newCode();
    const days = body.days ?? 14;
    const row = await this.prisma.creatorInvite.create({ data: { codeHash: hashCode(code), email: body.email?.trim().toLowerCase() || null, note: body.note?.trim() || null, createdById: auth.user.id, expiresAt: new Date(Date.now() + days * 86_400_000) } });
    await this.audit.record({ userId: auth.user.id, action: 'CREATOR_INVITE_CREATED', entityType: 'CreatorInvite', entityId: row.id, req, details: { email: row.email } });
    return { id: row.id, code, email: row.email, expiresAt: row.expiresAt };
  }

  @Get('invites')
  @ApiOperation({ summary: 'Recent invitation codes and whether they were used (the codes themselves are not kept)' })
  async invites() {
    const rows = await this.prisma.creatorInvite.findMany({ orderBy: { createdAt: 'desc' }, take: 100 });
    return { invites: rows.map((r) => ({ id: r.id, email: r.email, note: r.note, createdAt: r.createdAt, expiresAt: r.expiresAt, usedAt: r.usedAt, usedById: r.usedById })) };
  }
}
