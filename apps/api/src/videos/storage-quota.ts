import type { PrismaClient, User } from '@prisma/client';
import type { AppConfig } from '../config/config';
import { hasPremiumAccess, isPartner } from '../billing/billing';

/**
 * What a Space keeps in storage: every rendition, plus originals not yet removed by SOURCE_RETENTION_DAYS (and
 * uploads in progress, at their declared size). Ads are the advertiser's and do not count.
 */
export async function spaceStorageBytes(prisma: PrismaClient, channelId: string): Promise<number> {
  const [row] = await prisma.$queryRaw<{ renditions: bigint | null; sources: bigint | null }[]>`
    SELECT (SELECT coalesce(sum(r."fileSizeBytes"), 0) FROM "VideoRendition" r JOIN "Video" v ON v.id = r."videoId"
             WHERE v."channelId" = ${channelId} AND NOT v."isAd") AS renditions,
           (SELECT coalesce(sum(v."sourceSizeBytes"), 0) FROM "Video" v
             WHERE v."channelId" = ${channelId} AND NOT v."isAd"
               AND (v."sourceFileS3Key" IS NOT NULL OR v.status = 'UPLOADING')) AS sources`;
  return Number(row?.renditions ?? 0) + Number(row?.sources ?? 0);
}

/** The Space's limit in bytes, or null for no limit. */
export function storageQuota(config: AppConfig, owner: Pick<User, 'premiumUntil' | 'roles'>): number | null {
  if (isPartner(owner)) return null;
  const q = hasPremiumAccess(owner) ? config.media.storageQuotaPremiumBytes : config.media.storageQuotaBytes;
  return q > 0 ? q : null;
}

export const gb = (bytes: number) => (bytes / 1e9).toFixed(bytes < 10e9 ? 1 : 0);
