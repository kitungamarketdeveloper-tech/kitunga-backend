ALTER TABLE "media" DROP CONSTRAINT "media_purpose_check";
ALTER TABLE "media" ADD CONSTRAINT "media_purpose_check" CHECK ("purpose" IN ('PROFILE','PRODUCT','KYC','CATEGORY','BANNER','OPERATOR_LOGO'));
CREATE TABLE "mobile_money_operators" (
 "code" TEXT PRIMARY KEY, "name" TEXT NOT NULL, "logoId" TEXT REFERENCES "media"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "active" BOOLEAN NOT NULL DEFAULT true, "position" INTEGER NOT NULL, "updatedAt" TIMESTAMP(3) NOT NULL
);
INSERT INTO "mobile_money_operators" ("code","name","position","updatedAt") VALUES
 ('MPESA','M-Pesa',1,CURRENT_TIMESTAMP),('ORANGE_MONEY','Orange Money',2,CURRENT_TIMESTAMP),('AIRTEL_MONEY','Airtel Money',3,CURRENT_TIMESTAMP);
CREATE TABLE "payout_destinations" (
 "id" TEXT PRIMARY KEY, "userId" TEXT NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "operatorCode" TEXT NOT NULL REFERENCES "mobile_money_operators"("code") ON DELETE RESTRICT ON UPDATE CASCADE,
 "phone" TEXT NOT NULL CHECK ("phone" ~ '^\+243[1-9][0-9]{8}$'), "holderName" TEXT NOT NULL,
 "profileRevision" INTEGER NOT NULL, "status" TEXT NOT NULL DEFAULT 'PENDING' CHECK ("status" IN ('PENDING','VERIFIED','REJECTED','REVOKED')),
 "phoneVerifiedAt" TIMESTAMP(3) NOT NULL, "reviewedAt" TIMESTAMP(3), "reviewedBy" TEXT, "reason" TEXT,
 "protectedUntil" TIMESTAMP(3) NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "payout_destinations_userId_status_idx" ON "payout_destinations"("userId","status");
CREATE UNIQUE INDEX "payout_destinations_one_current" ON "payout_destinations"("userId") WHERE "status" IN ('PENDING','VERIFIED');
CREATE TABLE "payout_challenges" (
 "userId" TEXT PRIMARY KEY REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 "id" TEXT NOT NULL UNIQUE,"sessionId" TEXT NOT NULL,"loginPhone" TEXT NOT NULL,"operatorCode" TEXT NOT NULL,
 "phone" TEXT NOT NULL,"holderName" TEXT NOT NULL,"profileRevision" INTEGER NOT NULL,"otpHash" TEXT NOT NULL,
 "expiresAt" TIMESTAMP(3) NOT NULL,"attempts" INTEGER NOT NULL DEFAULT 0 CHECK ("attempts">=0),"lockedUntil" TIMESTAMP(3)
);
CREATE TABLE "business_dossiers" (
 "id" TEXT PRIMARY KEY,"customerId" TEXT NOT NULL REFERENCES "customer_profiles"("userId") ON DELETE RESTRICT ON UPDATE CASCADE,
 "revision" INTEGER NOT NULL,"snapshot" JSONB NOT NULL,"createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "business_dossiers_customerId_createdAt_idx" ON "business_dossiers"("customerId","createdAt");
CREATE TABLE "business_documents" (
 "id" TEXT PRIMARY KEY,"dossierId" TEXT NOT NULL REFERENCES "business_dossiers"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "mediaId" TEXT NOT NULL REFERENCES "media"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "kind" TEXT NOT NULL CHECK ("kind" IN ('IDENTITY','BUSINESS_PROOF','OTHER')),
 "status" TEXT NOT NULL DEFAULT 'PENDING' CHECK ("status" IN ('PENDING','APPROVED','REJECTED')),
 "reason" TEXT,"reviewedBy" TEXT,"reviewedAt" TIMESTAMP(3),
 UNIQUE ("dossierId","kind"),UNIQUE ("dossierId","mediaId")
);
CREATE INDEX "business_documents_mediaId_idx" ON "business_documents"("mediaId");
UPDATE "business_pricing_approvals" SET "status"='REVOKED',"approved"=false,"reason"='Nouvelle soumission documentaire requise' WHERE "status" IN ('PENDING','APPROVED');
DELETE FROM "financial_authorizations" WHERE "consumedAt" IS NULL;
