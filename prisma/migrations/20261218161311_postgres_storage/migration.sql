-- AlterEnum
ALTER TYPE "StorageKind" ADD VALUE 'POSTGRES';

-- CreateTable
CREATE TABLE "DocumentChunk" (
    "id" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "idx" INTEGER NOT NULL,
    "keyId" TEXT NOT NULL,
    "data" BYTEA NOT NULL,

    CONSTRAINT "DocumentChunk_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DocumentChunk_storageKey_idx_key" ON "DocumentChunk"("storageKey", "idx");
