-- CreateEnum
CREATE TYPE "SpaceEarning" AS ENUM ('FREE', 'PAID');

-- AlterEnum
ALTER TYPE "PaymentPurpose" ADD VALUE 'SPACE_MEMBERSHIP';

-- AlterTable
ALTER TABLE "Channel" ADD COLUMN     "earningMode" "SpaceEarning" NOT NULL DEFAULT 'FREE',
ADD COLUMN     "membershipUsdCents" INTEGER;

-- AlterTable
ALTER TABLE "Payment" ADD COLUMN     "creatorCents" INTEGER;

-- AlterTable
ALTER TABLE "Video" ADD COLUMN     "membersOnly" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "SpaceMembership" (
    "userId" TEXT NOT NULL,
    "channelId" TEXT NOT NULL,
    "until" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SpaceMembership_pkey" PRIMARY KEY ("userId","channelId")
);

-- CreateIndex
CREATE INDEX "SpaceMembership_channelId_until_idx" ON "SpaceMembership"("channelId", "until");

-- AddForeignKey
ALTER TABLE "SpaceMembership" ADD CONSTRAINT "SpaceMembership_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SpaceMembership" ADD CONSTRAINT "SpaceMembership_channelId_fkey" FOREIGN KEY ("channelId") REFERENCES "Channel"("id") ON DELETE CASCADE ON UPDATE CASCADE;

