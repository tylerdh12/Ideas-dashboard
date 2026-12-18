-- DropIndex
DROP INDEX "Embedding_dims_idx";

-- AlterTable
ALTER TABLE "AiSettings" ADD COLUMN     "embedModel" TEXT;

-- AlterTable
ALTER TABLE "Embedding" ADD COLUMN     "model" TEXT NOT NULL;

-- CreateIndex
CREATE INDEX "Embedding_model_dims_idx" ON "Embedding"("model", "dims");

