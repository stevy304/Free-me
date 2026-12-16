import { pendingViews } from '../media/views';
import { BadRequestException, Controller, Inject, Get, GoneException, NotFoundException, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../config/config';
import { recordOpened } from '../recommend/for-you';
import { ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../database/prisma.service';
import { CurrentAuth, RequireAuth } from '../common/auth.guard';
import type { AuthContext } from '../common/request';
import { publicChannel } from '../users/serialize';
import { PUBLIC_VIDEO, videoCard } from './serialize';
import { momentDetails } from './moments';
import { MediaUrls } from '../videos/media-urls';
import { isMember } from '../billing/billing';
import { hasPlus } from '../billing/billing';
import { RedisService } from '../database/redis.service';
import { ProgressBuffer } from '../media/progress';

/** Keyset pagination cursor: "<publishedAt ISO>_<id>", stable while new videos arrive. */
function parseCursor(cursor?: string) {
  if (!cursor) return null;
  const i = cursor.lastIndexOf('_');
  const at = new Date(cursor.slice(0, i));
  if (i < 0 || Number.isNaN(at.getTime())) throw new BadRequestException('Invalid cursor.');
  return { at, id: cursor.slice(i + 1) };
}
const pageSize = (v?: string) => Math.min(48, Math.max(1, Number(v) || 24));

@ApiTags('catalog')
@Controller()
export class CatalogController {
  private readonly positions: ProgressBuffer;
  constructor(private readonly prisma: PrismaService, private readonly urls: MediaUrls, private readonly redis: RedisService, @Inject(APP_CONFIG) private readonly config: AppConfig) {
    this.positions = new ProgressBuffer(prisma, redis.client);
  }

  @Get('categories')
  @ApiOperation({ summary: 'Video categories' })
  async categories() {
    return { categories: await this.prisma.read.category.findMany({ orderBy: { name: 'asc' }, select: { id: true, name: true, slug: true } }) };
  }

  private async page(where: Prisma.VideoWhereInput, cursor?: string, limit?: string) {
    const c = parseCursor(cursor);
    const take = pageSize(limit);
    const rows = await this.prisma.read.video.findMany({
      where: { AND: [where, PUBLIC_VIDEO, ...(c ? [{ OR: [{ publishedAt: { lt: c.at } }, { publishedAt: c.at, id: { lt: c.id } }] }] : [])] },
      orderBy: [{ publishedAt: 'desc' }, { id: 'desc' }], take: take + 1, include: { channel: true },
    });
    const more = rows.length > take;
    const items = rows.slice(0, take);
    const last = items.at(-1);
    return { videos: items.map((v) => videoCard(v, this.urls)), nextCursor: more && last ? `${last.publishedAt!.toISOString()}_${last.id}` : null };
  }

  @Get('videos')
  @ApiOperation({ summary: 'Latest public videos (home feed), optionally in one category' })
  @ApiQuery({ name: 'category', required: false }) @ApiQuery({ name: 'cursor', required: false }) @ApiQuery({ name: 'limit', required: false })
  @ApiQuery({ name: 'moments', required: false, description: 'true = only Moments (short vertical videos), false = no Moments' })
  @ApiQuery({ name: 'first', required: false, description: 'Moments: start with this one (a shared link, or an episode chosen from its series)' })
  async videos(@Query('category') category?: string, @Query('cursor') cursor?: string, @Query('limit') limit?: string, @Query('moments') moments?: string, @Query('first') first?: string) {
    const where: Prisma.VideoWhereInput = {
      ...(category ? { category: { slug: category } } : {}),
      ...(moments === 'true' ? { isShort: true } : moments === 'false' ? { isShort: false } : {}),
    };
    const page = await this.page(where, cursor, limit);
    if (moments !== 'true') return page;
    // Moments carry what is shown over them: description, tags, sound, and their place in a series.
    const lead = first && !cursor && /^[0-9a-f-]{36}$/.test(first)
      ? await this.prisma.read.video.findFirst({ where: { id: first, isShort: true, ...PUBLIC_VIDEO }, include: { channel: true } }) : null;
    const cards = lead ? [videoCard(lead, this.urls), ...page.videos.filter((v) => v.id !== lead.id)] : page.videos;
    const rows = await this.prisma.read.video.findMany({ where: { id: { in: cards.map((c) => c.id) } }, select: { id: true, description: true, soundTitle: true, seriesId: true, episodeNumber: true } });
    const details = await momentDetails(this.prisma.read, rows);
    return { ...page, videos: cards.map((c) => ({ ...c, moment: details.get(c.id) ?? null })) };
  }

  @Get('videos/:id')
  @ApiOperation({ summary: 'One video for its watch page (public and unlisted when ready; private only for its owner), with the viewer\'s own state' })
  async video(@Param('id', ParseUUIDPipe) id: string, @CurrentAuth() auth: AuthContext | null) {
    const v = await this.prisma.video.findUnique({ where: { id }, include: { channel: true, category: true, captions: { select: { language: true, source: true }, orderBy: { language: 'asc' } } } });
    const owner = !!auth && v?.channel.userId === auth.user.id;
    if (v?.takenDownAt && !owner) {
      throw new GoneException(v.takedownReason === 'COPYRIGHT' ? 'This video is no longer available because of a copyright notice.' : 'This video was removed for breaking the Community Guidelines.');
    }
    if (!v || (!owner && (v.status !== 'READY' || v.visibility === 'PRIVATE'))) throw new NotFoundException('This video is not available.');
    if (v.reviewHoldAt && !owner) throw new NotFoundException('This video is being reviewed by our moderators.');
    if (!v.safetyCheckedAt && !owner) throw new NotFoundException('This video is not available.');
    const card = videoCard(v, this.urls);
    // Members-only (paid Space): someone who is not a member sees the page, the picture and a Join button, not the video.
    const locked = v.membersOnly && !owner && !(await isMember(this.prisma, auth?.user.id, v.channelId));
    const fullQuality = owner || (!!auth && await hasPlus(this.prisma, auth.user));
    const [reaction, stored, following, saved, pending] = auth ? await Promise.all([
      this.prisma.like.findUnique({ where: { userId_videoId: { userId: auth.user.id, videoId: id } }, select: { isLike: true } }),
      this.prisma.watchHistory.findUnique({ where: { userId_videoId: { userId: auth.user.id, videoId: id } }, select: { progressSeconds: true, completed: true } }),
      this.prisma.subscription.findUnique({ where: { userId_channelId: { userId: auth.user.id, channelId: v.channelId } }, select: { id: true } }),
      this.prisma.playlistItem.count({ where: { videoId: id, playlist: { userId: auth.user.id } } }),
      this.positions.pending(auth.user.id, id),
    ]) : [null, null, null, 0, null];
    // Opened: no longer counts as shown and passed over in "For you".
    if (auth) await recordOpened(this.redis.client, auth.user.id, id);
    // A position saved in the last few seconds may not be in the database yet (see media/progress.ts).
    const history = pending ? { progressSeconds: pending.seconds, completed: pending.completed } : stored;
    // Views counted in the last few seconds are not in the database yet: shown at once (media/views.ts).
    const waiting = await pendingViews(this.redis.client, id);
    if (waiting) card.viewCount = (v.viewCount + BigInt(waiting)).toString();
    return {
      video: { ...card, thumbnailUrl: await this.urls.thumb(v), description: v.description, status: v.status, visibility: v.visibility, likeCount: v.likeCount,
        // Moments show their dislike count to everyone; on other videos it stays private to the creator (Creator Hub).
        ...(v.isShort ? { dislikeCount: v.dislikeCount } : {}), commentCount: v.commentCount,
        commentsOpen: v.commentsEnabled && !v.madeForKids, takenDownAt: v.takenDownAt,
        category: v.category ? { name: v.category.name, slug: v.category.slug } : null, playbackUrl: locked ? null : this.urls.playback(v, fullQuality),
        membersOnly: v.membersOnly, locked,
        membership: v.membersOnly ? { priceUsdCents: v.channel.earningMode === 'PAID' ? v.channel.membershipUsdCents : null } : null,
        // Set when this viewer gets a limited playlist: the player can say that higher qualities come with Premium.
        qualityLimit: fullQuality ? null : this.urls.qualityLimit(v),
        processingStage: v.processingStage, width: v.width, height: v.height, madeForKids: v.madeForKids,
        storyboardUrl: v.storyboard && v.status === 'READY' && !locked ? `/api/videos/${v.id}/storyboard.vtt` : null,
        captions: (locked ? [] : v.captions).map((c) => ({ language: c.language, auto: c.source === 'AUTO', url: `/api/videos/${v.id}/captions/${c.language}.vtt` })),
        channel: { ...card.channel, followerCount: v.channel.subscriberCount } },
      viewer: {
        signedIn: !!auth, isOwner: owner, following: !!following, saved: saved > 0,
        reaction: reaction ? (reaction.isLike ? 'like' : 'dislike') : 'none',
        // Resume where the viewer stopped, unless they finished it or barely started.
        resumeAt: history && !history.completed && history.progressSeconds >= 10 ? history.progressSeconds : 0,
      },
    };
  }

  @Get('search')
  @ApiOperation({ summary: 'Search public videos (ranked by how well they match, typos forgiven) and channels' })
  async search(@Query('q') q = '', @Query('cursor') cursor?: string) {
    const term = q.trim().replace(/\s+/g, ' ').slice(0, 100);
    if (!term) return { query: '', channels: [], videos: [], nextCursor: null };
    const offset = cursor && /^o:\d{1,5}$/.test(cursor) ? Number(cursor.slice(2)) : 0;
    // Popular searches repeat many times a minute: the same results for everyone are reused (FEED_CACHE_SECONDS).
    return this.redis.cached(`search:${offset}:${term}`, this.config.feedCacheSeconds, () => this.runSearch(term, offset));
  }

  private async runSearch(term: string, offset: number) {
    const take = 24;
    const words = term.toLowerCase().replace(/^@/, '').split(' ').filter(Boolean).slice(0, 8);
    const handle = term.replace(/^@/, '').toLowerCase();
    // One ranked query: whole words in the title count most, then the description, tags, the Space's name and a
    // close spelling of the title (pg_trgm, so "gorrilas" finds "Gorillas"); views only break ties.
    const [, rows, channels] = await this.prisma.read.$transaction([
      this.prisma.read.$executeRaw`SET LOCAL pg_trgm.word_similarity_threshold = 0.4`,
      this.prisma.read.$queryRaw<{ id: string }[]>`
        WITH q AS (SELECT plainto_tsquery('simple', ${term}) AS tsq),
        -- Matches found through indexes (full text, close spellings of titles and Space names, tags), then only
        -- those are ranked: a search never reads every video.
        found AS (
          SELECT v.id FROM "Video" v, q WHERE to_tsvector('simple'::regconfig, v.title || ' ' || coalesce(v.description, '')) @@ q.tsq
          UNION SELECT v.id FROM "Video" v WHERE ${term} <% v.title
          UNION SELECT v.id FROM "Channel" c JOIN "Video" v ON v."channelId" = c.id WHERE ${term} <% c.name
          UNION SELECT vt."videoId" FROM "Tag" t JOIN "VideoTag" vt ON vt."tagId" = t.id WHERE t.name = ANY(${words})
        )
        SELECT v.id FROM found f JOIN "Video" v ON v.id = f.id JOIN "Channel" c ON c.id = v."channelId", q
        WHERE v.status = 'READY' AND v.visibility = 'PUBLIC' AND v."mediaLocation" = 'PUBLIC' AND v."publishedAt" IS NOT NULL AND v."takenDownAt" IS NULL AND v."reviewHoldAt" IS NULL AND v."safetyCheckedAt" IS NOT NULL AND v."safetyLimitedAt" IS NULL
        ORDER BY (
            ts_rank(to_tsvector('simple', v.title), q.tsq) * 4
          + ts_rank(to_tsvector('simple', coalesce(v.description, '')), q.tsq)
          + word_similarity(${term}, v.title) * 2
          + CASE WHEN EXISTS (SELECT 1 FROM "VideoTag" vt JOIN "Tag" t ON t.id = vt."tagId" WHERE vt."videoId" = v.id AND t.name = ANY(${words})) THEN 1.5 ELSE 0 END
          + CASE WHEN ${term} <% c.name THEN 1 ELSE 0 END
          + ln(v."viewCount"::float8 + 1) * 0.05
        ) DESC, v."publishedAt" DESC, v.id
        LIMIT ${take + 1} OFFSET ${offset}`,
      this.prisma.read.channel.findMany({
        where: { OR: [{ name: { contains: term, mode: 'insensitive' } }, { handle: { contains: handle } }] },
        orderBy: { subscriberCount: 'desc' }, take: offset ? 0 : 5, // Spaces only on the first page
      }),
    ]);
    const ids = rows.slice(0, take).map((r) => r.id);
    const found = await this.prisma.read.video.findMany({ where: { id: { in: ids } }, include: { channel: true } });
    const byId = new Map(found.map((v) => [v.id, v]));
    const videos = ids.map((id) => byId.get(id)).filter((v) => !!v).map((v) => videoCard(v, this.urls));
    return { query: term, channels: channels.map(publicChannel), videos, nextCursor: rows.length > take ? `o:${offset + take}` : null };
  }

  @Get('search/suggest')
  @ApiOperation({ summary: 'Search suggestions while typing (titles and channels)' })
  async suggest(@Query('q') q = '') {
    const term = q.trim().slice(0, 60);
    if (term.length < 2) return { suggestions: [] };
    const [videos, channels] = await Promise.all([
      this.prisma.video.findMany({ where: { ...PUBLIC_VIDEO, title: { contains: term, mode: 'insensitive' } }, orderBy: { viewCount: 'desc' }, take: 8, select: { title: true } }),
      this.prisma.channel.findMany({ where: { OR: [{ name: { contains: term, mode: 'insensitive' } }, { handle: { startsWith: term.replace(/^@/, '').toLowerCase() } }] }, orderBy: { subscriberCount: 'desc' }, take: 3, select: { name: true } }),
    ]);
    return { suggestions: [...new Set([...channels.map((c) => c.name), ...videos.map((v) => v.title)])].slice(0, 10) };
  }

  @Get('feed/following')
  @RequireAuth()
  @ApiOperation({ summary: 'Channels I follow and their latest public videos' })
  async following(@CurrentAuth() auth: AuthContext, @Query('cursor') cursor?: string) {
    const subs = await this.prisma.subscription.findMany({ where: { userId: auth.user.id }, include: { channel: true }, orderBy: { createdAt: 'desc' }, take: 500 });
    const page = subs.length ? await this.page({ channelId: { in: subs.map((s) => s.channelId) } }, cursor) : { videos: [], nextCursor: null };
    return { channels: subs.map((s) => publicChannel(s.channel)), ...page };
  }
}
