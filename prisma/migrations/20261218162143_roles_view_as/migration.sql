-- AlterEnum
ALTER TYPE "UserRole" ADD VALUE 'DEVELOPER';

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "viewAsUserId" TEXT;
