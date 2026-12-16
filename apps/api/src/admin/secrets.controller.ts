import { BadRequestException, Body, Controller, Get, HttpCode, Inject, Post, Put, Req } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsObject } from 'class-validator';
import { CurrentAuth, RequireAuth } from '../common/auth.guard';
import { AuditService } from '../common/audit.service';
import type { AppRequest, AuthContext } from '../common/request';
import { APP_CONFIG, type AppConfig } from '../config/config';
import { PrismaService } from '../database/prisma.service';
import { callGpu } from '../media/gpu-burst';
import { aiModerator } from '../safety/ai';
import { SECRETS, SECRET_NAMES, saveSecrets, secret, secretStatus, type SecretName } from '../settings/secrets';
import { connectMobileMoney, MOBILE_MONEY_SECRETS, mobileMoneyState } from '../billing/mobile-money';

class SecretsDto { @IsObject() values!: Record<string, string> }

/** Administration → Secrets: keys for outside services, write-only (settings/secrets.ts). */
@ApiTags('admin')
@Controller('admin/secrets')
@RequireAuth('ADMIN')
export class SecretsController {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService, @Inject(APP_CONFIG) private readonly config: AppConfig) {}

  @Get()
  @ApiOperation({ summary: 'Which keys are set and where from (never their values)' })
  async list() { return { secrets: await secretStatus(this.prisma, this.config), mobileMoney: await mobileMoneyState(this.prisma) }; }

  @Put()
  @ApiOperation({ summary: 'Save keys (only the ones given; an empty value removes a saved one). The values are never returned.' })
  async save(@Body() body: SecretsDto, @CurrentAuth() auth: AuthContext, @Req() req: AppRequest) {
    const values: Partial<Record<SecretName, string>> = {};
    for (const [name, value] of Object.entries(body.values)) {
      if (!(SECRET_NAMES as string[]).includes(name)) throw new BadRequestException(`Unknown key: ${name}.`);
      if (typeof value !== 'string' || value.length > 500) throw new BadRequestException(`${SECRETS[name as SecretName].label}: not a valid value.`);
      const v = value.trim();
      if (v && !SECRETS[name as SecretName].pattern.test(v)) throw new BadRequestException(`${SECRETS[name as SecretName].label}: that does not look right (${SECRETS[name as SecretName].hint}).`);
      values[name as SecretName] = v;
    }
    const changed = await saveSecrets(this.prisma, this.config, values, auth.user.id);
    // Which keys changed, never their values.
    if (changed.length) await this.audit.record({ userId: auth.user.id, action: 'SECRETS_SAVED', entityType: 'AppSetting', entityId: 'secrets', req, details: { keys: changed } });
    // MTN or Airtel keys changed: find out which environment takes them and switch the method on (or off).
    const mobileMoney = changed.some((n) => (MOBILE_MONEY_SECRETS as readonly string[]).includes(n))
      ? await connectMobileMoney(this.prisma, this.config, auth.user.id) : await mobileMoneyState(this.prisma);
    return { saved: changed, secrets: await secretStatus(this.prisma, this.config), mobileMoney };
  }

  @Post('check-mobile-money')
  @HttpCode(200)
  @ApiOperation({ summary: 'Asks MTN and Airtel again whether the saved keys work, live or sandbox, and switches each on or off' })
  async checkMobileMoney(@CurrentAuth() auth: AuthContext) {
    return { mobileMoney: await connectMobileMoney(this.prisma, this.config, auth.user.id), secrets: await secretStatus(this.prisma, this.config) };
  }

  @Post('test-ai')
  @HttpCode(200)
  @ApiOperation({ summary: 'Sends one small, harmless request to each AI moderator model (Haiku, then Opus) and says whether the key works' })
  async testAi() {
    const ai = await aiModerator(this.prisma, this.config);
    if (!ai) throw new BadRequestException('No Anthropic key is set.');
    return { models: await ai.test() };
  }

  @Post('test-gpu')
  @HttpCode(200)
  @ApiOperation({ summary: 'Asks the GPU start link to start a GPU, test its video encoder and answer (takes up to 3 minutes; takes no videos)' })
  async testGpu() {
    const [url, token] = await Promise.all([secret(this.prisma, this.config, 'GPU_START_URL'), secret(this.prisma, this.config, 'GPU_START_TOKEN')]);
    if (!url || !token) throw new BadRequestException('Save the GPU start link and the GPU start password first.');
    const started = Date.now();
    const reply = await callGpu(url, token, 'check', 180_000).catch((e: Error) => ({ ok: false, message: e.name === 'TimeoutError' ? 'No answer within 3 minutes.' : e.message }));
    return { ...reply, ms: Date.now() - started };
  }
}
