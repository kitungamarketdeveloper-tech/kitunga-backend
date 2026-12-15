ALTER TABLE "kyc_requests" ADD COLUMN "policyVersion" INTEGER NOT NULL DEFAULT 1 CHECK ("policyVersion">=1),
 ADD COLUMN "previousRequestId" TEXT;
-- Replace the two legacy state checks; keep the payout and revision constraints.
DO $$
DECLARE c record;
BEGIN
 FOR c IN SELECT conname FROM pg_constraint WHERE conrelid='kyc_requests'::regclass AND contype='c'
 AND (strpos(pg_get_constraintdef(oid),'''SUPERSEDED''')>0 OR (strpos(pg_get_constraintdef(oid),'"reviewedBy"')>0 AND strpos(pg_get_constraintdef(oid),'"reviewReason"')>0))
 LOOP EXECUTE format('ALTER TABLE "kyc_requests" DROP CONSTRAINT %I',c.conname); END LOOP;
END $$;
ALTER TABLE "kyc_requests" ADD CONSTRAINT "kyc_requests_status_v2" CHECK ("status" IN ('PENDING','APPROVED','REJECTED','SUPERSEDED','CHANGES_REQUESTED'));
ALTER TABLE "kyc_requests" ADD CONSTRAINT "kyc_requests_decision_v2" CHECK (
 ("status" IN ('APPROVED','REJECTED','CHANGES_REQUESTED')) = ("reviewedBy" IS NOT NULL AND "reviewedAt" IS NOT NULL AND "reviewReason" IS NOT NULL));
CREATE TABLE "kyc_documents" (
 "id" TEXT PRIMARY KEY, "requestId" TEXT NOT NULL REFERENCES "kyc_requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "mediaId" TEXT NOT NULL REFERENCES "media"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "kind" TEXT NOT NULL CHECK ("kind" IN ('IDENTITY','FARM_ATTESTATION','FARM_PHOTO','RIDER_PHOTO','VEHICLE_DOCUMENT','OTHER')),
 "required" BOOLEAN NOT NULL, "status" TEXT NOT NULL DEFAULT 'PENDING' CHECK ("status" IN ('PENDING','APPROVED','REJECTED')),
 "reviewedBy" TEXT, "reviewedAt" TIMESTAMP(3), "reason" TEXT,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CHECK (("status"<>'PENDING')=("reviewedBy" IS NOT NULL AND "reviewedAt" IS NOT NULL AND "reason" IS NOT NULL)),
 UNIQUE ("requestId","kind"), UNIQUE ("requestId","mediaId")
);
CREATE INDEX "kyc_documents_mediaId_idx" ON "kyc_documents"("mediaId");
-- Legacy single-document approvals are historical, not compliant with policy v2.
-- Advance the current profile revision instead of deleting previous decisions.
UPDATE "partner_profiles" p SET "revision"=p."revision"+1, "updatedAt"=CURRENT_TIMESTAMP
 WHERE EXISTS (SELECT 1 FROM "kyc_requests" r WHERE r."userId"=p."userId" AND r."role"=p."role" AND r."revision"=p."revision" AND r."status" IN ('PENDING','APPROVED'));
UPDATE "kyc_requests" SET "status"='SUPERSEDED' WHERE "status"='PENDING';
UPDATE "rider_operations" SET "available"=false, "availabilityChangedAt"=CURRENT_TIMESTAMP,
 "lastLatitude"=NULL,"lastLongitude"=NULL,"lastAccuracy"=NULL,"locationObservedAt"=NULL,"locationReceivedAt"=NULL,"updatedAt"=CURRENT_TIMESTAMP
 WHERE "currentMissionId" IS NULL;
DELETE FROM "financial_authorizations" WHERE "consumedAt" IS NULL AND "userId" IN (SELECT "userId" FROM "kyc_requests" WHERE "role"='FARMER');
