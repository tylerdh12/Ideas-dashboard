-- Admin-configurable stages: each deal keeps its stage category (enum) plus the configured stage key.
ALTER TABLE "Opportunity" ADD COLUMN "stageKey" TEXT;
UPDATE "Opportunity" SET "stageKey" = "stage"::text;

ALTER TABLE "StageChange" ADD COLUMN "fromKey" TEXT, ADD COLUMN "toKey" TEXT;
UPDATE "StageChange" SET "fromKey" = "fromStage"::text, "toKey" = "toStage"::text;

-- Admin-editable no-bid reasons: store keys as text instead of a fixed enum.
ALTER TABLE "Opportunity" ALTER COLUMN "noBidReasons" DROP DEFAULT;
ALTER TABLE "Opportunity" ALTER COLUMN "noBidReasons" TYPE TEXT[] USING "noBidReasons"::text[];
ALTER TABLE "Opportunity" ALTER COLUMN "noBidReasons" SET DEFAULT ARRAY[]::TEXT[];
DROP TYPE "NoBidReason";
