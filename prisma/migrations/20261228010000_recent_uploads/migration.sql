-- Starter's free uploads are counted per 30 days. The times are kept on the Space, so deleting a draft
-- does not give a free upload back. Backfilled from the last 30 days of uploads.
ALTER TABLE "Channel" ADD COLUMN "recentUploads" TIMESTAMP(3)[] NOT NULL DEFAULT ARRAY[]::TIMESTAMP(3)[];
UPDATE "Channel" c SET "recentUploads" = sub.times
FROM (SELECT v."channelId", array_agg(v."createdAt" ORDER BY v."createdAt") AS times FROM "Video" v
      WHERE NOT v."isAd" AND NOT v."isShort" AND v."createdAt" > now() - interval '30 days' GROUP BY v."channelId") sub
WHERE sub."channelId" = c.id;
