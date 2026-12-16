-- Creator access: applications reviewed by an administrator, and invitation codes.
CREATE TYPE "CreatorApplicationStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

CREATE TABLE "CreatorApplication" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "about" TEXT NOT NULL,
    "links" TEXT,
    "country" TEXT,
    "status" "CreatorApplicationStatus" NOT NULL DEFAULT 'PENDING',
    "inviteId" TEXT,
    "reviewNote" TEXT,
    "reviewedById" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CreatorApplication_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CreatorInvite" (
    "id" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "email" TEXT,
    "note" TEXT,
    "createdById" TEXT NOT NULL,
    "usedById" TEXT,
    "usedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CreatorInvite_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "CreatorApplication_userId_key" ON "CreatorApplication"("userId");
CREATE INDEX "CreatorApplication_status_createdAt_idx" ON "CreatorApplication"("status", "createdAt");
CREATE UNIQUE INDEX "CreatorInvite_codeHash_key" ON "CreatorInvite"("codeHash");
CREATE INDEX "CreatorInvite_createdAt_idx" ON "CreatorInvite"("createdAt");

ALTER TABLE "CreatorApplication" ADD CONSTRAINT "CreatorApplication_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
