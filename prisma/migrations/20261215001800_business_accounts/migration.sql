ALTER TABLE "customer_profiles"
 ADD COLUMN "businessRepresentative" TEXT,
 ADD COLUMN "businessAddress" TEXT,
 ADD COLUMN "businessNif" TEXT,
 ADD COLUMN "businessRccm" TEXT,
 ADD COLUMN "businessRevision" INTEGER NOT NULL DEFAULT 1 CHECK ("businessRevision">=1);
ALTER TABLE "business_pricing_approvals"
 ADD COLUMN "status" TEXT NOT NULL DEFAULT 'REVOKED',
 ADD COLUMN "revision" INTEGER NOT NULL DEFAULT 0 CHECK ("revision">=0),
 ADD COLUMN "requestId" TEXT,
 ADD COLUMN "submittedAt" TIMESTAMP(3),
 ADD COLUMN "reviewedAt" TIMESTAMP(3),
 ADD COLUMN "reviewedBy" TEXT,
 ADD COLUMN "reason" TEXT;
-- Legacy approvals have no versioned reviewed dossier; require a new review.
UPDATE "business_pricing_approvals" SET "approved"=false,"reason"='Nouvelle validation requise après migration';
ALTER TABLE "business_pricing_approvals" ADD CONSTRAINT "business_approval_status"
 CHECK ("status" IN ('PENDING','APPROVED','REJECTED','REVOKED') AND "approved"=("status"='APPROVED'));
ALTER TABLE "business_pricing_approvals" ADD CONSTRAINT "business_approval_request"
 CHECK ("status"='REVOKED' OR ("requestId" IS NOT NULL AND "submittedAt" IS NOT NULL AND "revision">=1));
CREATE UNIQUE INDEX "business_pricing_approvals_requestId_key" ON "business_pricing_approvals"("requestId");
CREATE INDEX "business_pricing_approvals_status_submittedAt_idx" ON "business_pricing_approvals"("status","submittedAt");
