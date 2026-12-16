import { BadRequestException, Body, Controller, Get, Header, Put, Req } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsIn, IsOptional, IsString, Matches, MaxLength, ValidateNested } from 'class-validator';
import { CurrentAuth, RequireAuth } from '../common/auth.guard';
import { AuditService } from '../common/audit.service';
import type { AppRequest, AuthContext } from '../common/request';
import { PrismaService } from '../database/prisma.service';

/** Interface languages whose words administrators may change (the web app's dictionaries). */
export const TEXT_LANGS = ['en', 'rw', 'fr'] as const;
type TextLang = (typeof TEXT_LANGS)[number];
const settingKey = (lang: TextLang) => `texts:${lang}`;

class TextChange {
  @IsIn(TEXT_LANGS as unknown as string[]) lang!: TextLang;
  @IsString() @Matches(/^[A-Za-z0-9_.-]{1,100}$/) key!: string;
  /** The new wording; null (or an empty string) puts the built-in wording back. */
  @IsOptional() @IsString() @MaxLength(1000) value?: string | null;
}
class TextChangesDto { @IsArray() @ArrayMaxSize(500) @ValidateNested({ each: true }) @Type(() => TextChange) changes!: TextChange[] }

async function loadAll(prisma: PrismaService['read']): Promise<Record<TextLang, Record<string, string>>> {
  const rows = await prisma.appSetting.findMany({ where: { key: { in: TEXT_LANGS.map(settingKey) } } });
  const out = { en: {}, rw: {}, fr: {} } as Record<TextLang, Record<string, string>>;
  for (const r of rows) out[r.key.slice('texts:'.length) as TextLang] = (r.value ?? {}) as Record<string, string>;
  return out;
}

/**
 * Words of the interface changed by administrators (Administration → Words): "Moments" can become another word in
 * Kinyarwanda without a release. The web app's built-in dictionaries stay the defaults; these replace single entries.
 */
@ApiTags('texts')
@Controller()
export class TextsController {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  @Get('texts')
  @Header('Cache-Control', 'public, max-age=30')
  @ApiOperation({ summary: 'Words administrators changed, per language ({ rw: { "nav.moments": "…" } })' })
  async overrides() { return { texts: await loadAll(this.prisma.read) }; }

  @Get('admin/texts')
  @RequireAuth('ADMIN')
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({ summary: 'Words administrators changed, with who changed them last' })
  async adminList() {
    const rows = await this.prisma.appSetting.findMany({ where: { key: { in: TEXT_LANGS.map(settingKey) } }, select: { key: true, updatedAt: true } });
    return { texts: await loadAll(this.prisma), updatedAt: Object.fromEntries(rows.map((r) => [r.key.slice(6), r.updatedAt])) };
  }

  @Put('admin/texts')
  @RequireAuth('ADMIN')
  @ApiOperation({ summary: 'Change or reset words (several at once); each change is one key in one language' })
  async save(@Body() body: TextChangesDto, @CurrentAuth() auth: AuthContext, @Req() req: AppRequest) {
    if (!body.changes.length) throw new BadRequestException('Nothing to save.');
    const byLang = new Map<TextLang, { set: Record<string, string>; reset: string[] }>();
    for (const c of body.changes) {
      const entry = byLang.get(c.lang) ?? { set: {}, reset: [] };
      const v = (c.value ?? '').trim();
      if (v) { entry.set[c.key] = v; entry.reset = entry.reset.filter((k) => k !== c.key); } else { delete entry.set[c.key]; entry.reset.push(c.key); }
      byLang.set(c.lang, entry);
    }
    // One statement per language, merged inside PostgreSQL: two administrators saving different words never undo each other.
    await this.prisma.$transaction([...byLang].map(([lang, { set, reset }]) => this.prisma.$executeRaw`
      INSERT INTO "AppSetting" (key, value, "updatedBy", "updatedAt")
      VALUES (${settingKey(lang)}, ${JSON.stringify(set)}::jsonb - ${reset}::text[], ${auth.user.id}, now())
      ON CONFLICT (key) DO UPDATE SET value = ("AppSetting".value || EXCLUDED.value) - ${reset}::text[], "updatedBy" = EXCLUDED."updatedBy", "updatedAt" = now()`));
    await this.audit.record({ userId: auth.user.id, action: 'TEXTS_CHANGED', entityType: 'AppSetting', entityId: 'texts', req,
      details: { changes: body.changes.slice(0, 50).map((c) => ({ lang: c.lang, key: c.key, value: c.value?.trim() || null })) } });
    return { texts: await loadAll(this.prisma) };
  }
}
