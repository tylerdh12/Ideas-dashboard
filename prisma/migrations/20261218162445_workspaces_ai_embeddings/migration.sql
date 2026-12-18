-- CreateEnum
CREATE TYPE "EmbeddingSource" AS ENUM ('DEAL', 'NOTE', 'DOCUMENT');

-- AlterEnum
ALTER TYPE "AiProviderKind" ADD VALUE 'WORKSPACES_LLM';

-- AlterEnum
BEGIN;
CREATE TYPE "StorageKind_new" AS ENUM ('POSTGRES', 'S3', 'LOCAL');
ALTER TABLE "Document" ALTER COLUMN "storage" TYPE "StorageKind_new" USING ("storage"::text::"StorageKind_new");
ALTER TYPE "StorageKind" RENAME TO "StorageKind_old";
ALTER TYPE "StorageKind_new" RENAME TO "StorageKind";
DROP TYPE "StorageKind_old";
COMMIT;

-- AlterTable
ALTER TABLE "AiSettings" ADD COLUMN     "embedKeyCipher" TEXT,
ADD COLUMN     "embedKeyLast4" TEXT;

-- CreateTable
CREATE TABLE "Embedding" (
    "id" TEXT NOT NULL,
    "opportunityId" TEXT NOT NULL,
    "sourceType" "EmbeddingSource" NOT NULL,
    "sourceId" TEXT NOT NULL,
    "chunkIdx" INTEGER NOT NULL,
    "dims" INTEGER NOT NULL,
    "keyId" TEXT NOT NULL,
    "vector" BYTEA NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Embedding_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Embedding_opportunityId_idx" ON "Embedding"("opportunityId");

-- CreateIndex
CREATE INDEX "Embedding_dims_idx" ON "Embedding"("dims");

-- CreateIndex
CREATE UNIQUE INDEX "Embedding_sourceType_sourceId_chunkIdx_key" ON "Embedding"("sourceType", "sourceId", "chunkIdx");

-- AddForeignKey
ALTER TABLE "Embedding" ADD CONSTRAINT "Embedding_opportunityId_fkey" FOREIGN KEY ("opportunityId") REFERENCES "Opportunity"("id") ON DELETE CASCADE ON UPDATE CASCADE;

