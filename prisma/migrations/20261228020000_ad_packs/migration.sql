-- Ad packs for individuals (views at a pack price), the launch offer, city and topic targeting, Call and WhatsApp buttons.
ALTER TABLE "Campaign" ADD COLUMN "pack" TEXT;
ALTER TABLE "Campaign" ADD COLUMN "launchOffer" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Campaign" ADD COLUMN "targetCities" TEXT[] DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "Campaign" ADD COLUMN "targetCategoryIds" TEXT[] DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "Campaign" ADD COLUMN "phone" TEXT;

-- An ad view is counted (and charged) once watched for 5 seconds, or to the end when shorter. Views recorded
-- before this change were counted when they started.
ALTER TABLE "AdImpression" ADD COLUMN "counted" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "AdImpression" ALTER COLUMN "counted" SET DEFAULT false;
