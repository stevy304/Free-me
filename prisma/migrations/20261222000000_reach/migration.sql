-- Reach, like YouTube Studio: impressions, click-through rate and traffic sources (media/sources.ts).
CREATE TABLE "VideoSourceStat" (
    "videoId" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "source" TEXT NOT NULL,
    "impressions" INTEGER NOT NULL DEFAULT 0,
    "views" INTEGER NOT NULL DEFAULT 0,
    "watchSeconds" BIGINT NOT NULL DEFAULT 0,

    CONSTRAINT "VideoSourceStat_pkey" PRIMARY KEY ("videoId","day","source")
);

CREATE INDEX "VideoSourceStat_day_idx" ON "VideoSourceStat"("day");

ALTER TABLE "VideoSourceStat" ADD CONSTRAINT "VideoSourceStat_videoId_fkey" FOREIGN KEY ("videoId") REFERENCES "Video"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Every feed together, per day, source, reason and position: whether the recommendation weights work.
CREATE TABLE "FeedStat" (
    "day" DATE NOT NULL,
    "source" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "impressions" INTEGER NOT NULL DEFAULT 0,
    "views" INTEGER NOT NULL DEFAULT 0,
    "watchSeconds" BIGINT NOT NULL DEFAULT 0,

    CONSTRAINT "FeedStat_pkey" PRIMARY KEY ("day","source","reason","position")
);
