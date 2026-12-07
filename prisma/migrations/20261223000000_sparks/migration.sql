-- Sparks: a monthly allowance per account, given to videos; and the monthly community pool split by watch time, Sparks and views.
CREATE TABLE "SparkGift" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "videoId" TEXT NOT NULL,
    "channelId" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "fromLike" BOOLEAN NOT NULL DEFAULT false,
    "month" DATE NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SparkGift_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "SparkGift_userId_month_idx" ON "SparkGift"("userId", "month");
CREATE INDEX "SparkGift_month_channelId_idx" ON "SparkGift"("month", "channelId");
CREATE INDEX "SparkGift_videoId_idx" ON "SparkGift"("videoId");

ALTER TABLE "SparkGift" ADD CONSTRAINT "SparkGift_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SparkGift" ADD CONSTRAINT "SparkGift_videoId_fkey" FOREIGN KEY ("videoId") REFERENCES "Video"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "CommunityPool" (
    "id" TEXT NOT NULL,
    "month" DATE NOT NULL,
    "source" TEXT NOT NULL,
    "currency" TEXT NOT NULL,
    "grossCents" BIGINT NOT NULL,
    "poolCents" BIGINT NOT NULL,
    "allocatedCents" BIGINT NOT NULL,
    "channels" INTEGER NOT NULL,
    "rule" TEXT NOT NULL,
    "note" TEXT,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CommunityPool_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "CommunityPool_month_source_key" ON "CommunityPool"("month", "source");
