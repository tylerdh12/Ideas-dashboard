-- CreateEnum
CREATE TYPE "SolicitationPhase" AS ENUM ('RFI', 'DRAFT', 'FINAL', 'NEGOTIATION', 'EVALUATION');

-- CreateEnum
CREATE TYPE "NoBidReason" AS ENUM ('OFF_NET_UNAVAILABLE', 'PHYSICAL_DIVERSITY', 'SMALL_BUSINESS_SET_ASIDE', 'COMPRESSED_SCHEDULE', 'INVOICING_TERMS', 'G_INVOICING', 'BELOW_MINIMUM', 'LOW_PWIN', 'RESELLER_DISADVANTAGE', 'PRODUCT_NOT_SUPPORTED', 'OCONUS', 'RESOURCE_CAPACITY', 'OTHER');

-- CreateEnum
CREATE TYPE "SalesAck" AS ENUM ('NOT_SENT', 'PENDING', 'ACKNOWLEDGED', 'DECLINED');

-- CreateEnum
CREATE TYPE "LinkKind" AS ENUM ('PAIRED', 'RELATED');

-- CreateEnum
CREATE TYPE "TaskStatus" AS ENUM ('OPEN', 'DONE');

-- CreateEnum
CREATE TYPE "SuggestionStatus" AS ENUM ('PENDING', 'APPLIED', 'DISMISSED');

-- AlterTable
ALTER TABLE "Document" ADD COLUMN     "cui" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Opportunity" ADD COLUMN     "account" TEXT,
ADD COLUMN     "containsCui" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "crmOpportunityId" TEXT,
ADD COLUMN     "eInvoicing" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "engagementScriptId" TEXT,
ADD COLUMN     "internalDueDate" TIMESTAMP(3),
ADD COLUMN     "issuedDate" TIMESTAMP(3),
ADD COLUMN     "legalReviewDate" TIMESTAMP(3),
ADD COLUMN     "lessonsLearned" TEXT,
ADD COLUMN     "locationBase" TEXT,
ADD COLUMN     "locationCity" TEXT,
ADD COLUMN     "locationNeedsReview" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "locationState" TEXT,
ADD COLUMN     "lpta" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "needsReReview" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "noBidOther" TEXT,
ADD COLUMN     "noBidReasons" "NoBidReason"[] DEFAULT ARRAY[]::"NoBidReason"[],
ADD COLUMN     "reReviewReason" TEXT,
ADD COLUMN     "reversedAt" TIMESTAMP(3),
ADD COLUMN     "reversedToNoBid" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "rfpReleaseDate" TIMESTAMP(3),
ADD COLUMN     "salesAck" "SalesAck" NOT NULL DEFAULT 'NOT_SENT',
ADD COLUMN     "salesAckAt" TIMESTAMP(3),
ADD COLUMN     "salesAckBy" TEXT,
ADD COLUMN     "salesDeclineReason" TEXT,
ADD COLUMN     "sentToSalesAt" TIMESTAMP(3),
ADD COLUMN     "solicitationPhase" "SolicitationPhase",
ADD COLUMN     "taskAccepted" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "taskAcceptedAt" TIMESTAMP(3),
ADD COLUMN     "taskAcceptedBy" TEXT,
ADD COLUMN     "userAgency" TEXT;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "newNoticeEmail" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "Amendment" (
    "id" TEXT NOT NULL,
    "opportunityId" TEXT NOT NULL,
    "ideasId" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "changes" JSONB,
    "note" TEXT,
    "sourceUrl" TEXT,
    "capturedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Amendment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OpportunityLink" (
    "id" TEXT NOT NULL,
    "fromId" TEXT NOT NULL,
    "toId" TEXT NOT NULL,
    "kind" "LinkKind" NOT NULL DEFAULT 'RELATED',
    "mustWinTogether" BOOLEAN NOT NULL DEFAULT false,
    "note" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OpportunityLink_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DealTask" (
    "id" TEXT NOT NULL,
    "opportunityId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "ownerId" TEXT,
    "dueDate" TIMESTAMP(3),
    "status" "TaskStatus" NOT NULL DEFAULT 'OPEN',
    "notes" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "doneAt" TIMESTAMP(3),

    CONSTRAINT "DealTask_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Notification" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "href" TEXT,
    "readAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Notification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Setting" (
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Setting_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "EmailTemplate" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "to" TEXT NOT NULL DEFAULT '',
    "cc" TEXT NOT NULL DEFAULT '',
    "subject" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "marksSentToSales" BOOLEAN NOT NULL DEFAULT false,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EmailTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OutcomeSuggestion" (
    "id" TEXT NOT NULL,
    "messageId" TEXT NOT NULL,
    "opportunityId" TEXT,
    "ideasId" TEXT,
    "result" TEXT NOT NULL,
    "awardedTo" TEXT,
    "subject" TEXT NOT NULL,
    "receivedAt" TIMESTAMP(3),
    "status" "SuggestionStatus" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),

    CONSTRAINT "OutcomeSuggestion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Counter" (
    "key" TEXT NOT NULL,
    "value" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "Counter_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE UNIQUE INDEX "Amendment_ideasId_key" ON "Amendment"("ideasId");

-- CreateIndex
CREATE INDEX "Amendment_opportunityId_idx" ON "Amendment"("opportunityId");

-- CreateIndex
CREATE INDEX "OpportunityLink_toId_idx" ON "OpportunityLink"("toId");

-- CreateIndex
CREATE UNIQUE INDEX "OpportunityLink_fromId_toId_key" ON "OpportunityLink"("fromId", "toId");

-- CreateIndex
CREATE INDEX "DealTask_opportunityId_idx" ON "DealTask"("opportunityId");

-- CreateIndex
CREATE INDEX "DealTask_ownerId_status_idx" ON "DealTask"("ownerId", "status");

-- CreateIndex
CREATE INDEX "Notification_userId_readAt_idx" ON "Notification"("userId", "readAt");

-- CreateIndex
CREATE UNIQUE INDEX "EmailTemplate_key_key" ON "EmailTemplate"("key");

-- CreateIndex
CREATE UNIQUE INDEX "OutcomeSuggestion_messageId_key" ON "OutcomeSuggestion"("messageId");

-- CreateIndex
CREATE INDEX "OutcomeSuggestion_status_idx" ON "OutcomeSuggestion"("status");

-- CreateIndex
CREATE INDEX "Opportunity_crmOpportunityId_idx" ON "Opportunity"("crmOpportunityId");

-- AddForeignKey
ALTER TABLE "Amendment" ADD CONSTRAINT "Amendment_opportunityId_fkey" FOREIGN KEY ("opportunityId") REFERENCES "Opportunity"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OpportunityLink" ADD CONSTRAINT "OpportunityLink_fromId_fkey" FOREIGN KEY ("fromId") REFERENCES "Opportunity"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OpportunityLink" ADD CONSTRAINT "OpportunityLink_toId_fkey" FOREIGN KEY ("toId") REFERENCES "Opportunity"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DealTask" ADD CONSTRAINT "DealTask_opportunityId_fkey" FOREIGN KEY ("opportunityId") REFERENCES "Opportunity"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DealTask" ADD CONSTRAINT "DealTask_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "TeamMember"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OutcomeSuggestion" ADD CONSTRAINT "OutcomeSuggestion_opportunityId_fkey" FOREIGN KEY ("opportunityId") REFERENCES "Opportunity"("id") ON DELETE SET NULL ON UPDATE CASCADE;

