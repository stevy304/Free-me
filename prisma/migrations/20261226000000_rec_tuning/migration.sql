-- CreateTable
CREATE TABLE "RecWeights" (
    "id" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "weights" JSONB NOT NULL,
    "trainedOn" INTEGER NOT NULL DEFAULT 0,
    "note" TEXT,
    "result" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedAt" TIMESTAMP(3),
    "decidedAt" TIMESTAMP(3),

    CONSTRAINT "RecWeights_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RecSample" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "videoId" TEXT NOT NULL,
    "weightsId" TEXT,
    "position" INTEGER NOT NULL,
    "x" DOUBLE PRECISION[],
    "shownAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "opened" BOOLEAN,
    "watchedHalf" BOOLEAN,

    CONSTRAINT "RecSample_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RecWeights_status_idx" ON "RecWeights"("status");
CREATE UNIQUE INDEX "RecSample_userId_videoId_shownAt_key" ON "RecSample"("userId", "videoId", "shownAt");
CREATE INDEX "RecSample_shownAt_idx" ON "RecSample"("shownAt");
CREATE INDEX "RecSample_weightsId_shownAt_idx" ON "RecSample"("weightsId", "shownAt");
