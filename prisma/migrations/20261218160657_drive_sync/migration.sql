-- CreateEnum
CREATE TYPE "IntegrationKind" AS ENUM ('WORKSPACES_DRIVE');

-- AlterTable
ALTER TABLE "Document" ADD COLUMN     "driveError" TEXT,
ADD COLUMN     "driveFileId" TEXT,
ADD COLUMN     "driveSyncedAt" TIMESTAMP(3),
ADD COLUMN     "driveUrl" TEXT;

-- CreateTable
CREATE TABLE "UserIntegration" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" "IntegrationKind" NOT NULL,
    "tokenCipher" TEXT NOT NULL,
    "tokenLast4" TEXT NOT NULL,
    "verifiedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UserIntegration_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "UserIntegration_userId_kind_key" ON "UserIntegration"("userId", "kind");

-- AddForeignKey
ALTER TABLE "UserIntegration" ADD CONSTRAINT "UserIntegration_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
