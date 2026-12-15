CREATE TABLE "rider_identities" (
 "userId" TEXT PRIMARY KEY REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "firstName" TEXT NOT NULL, "lastName" TEXT NOT NULL, "employeeCode" TEXT NOT NULL UNIQUE,
 "provisionedBy" TEXT NOT NULL, "provisionedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "activatedAt" TIMESTAMP(3)
);
CREATE TABLE "rider_challenges" (
 "phone" TEXT NOT NULL, "purpose" TEXT NOT NULL CHECK ("purpose" IN ('ACTIVATION','RECOVERY')),
 "userId" TEXT NOT NULL REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 "otpHash" TEXT NOT NULL, "expiresAt" TIMESTAMP(3) NOT NULL,
 "attempts" INTEGER NOT NULL DEFAULT 0 CHECK ("attempts">=0), "lockedUntil" TIMESTAMP(3),
 "ticketHash" TEXT, "ticketExpiresAt" TIMESTAMP(3), PRIMARY KEY ("phone","purpose")
);
CREATE INDEX "rider_challenges_userId_idx" ON "rider_challenges"("userId");
CREATE TABLE "rider_login_attempts" (
 "phone" TEXT PRIMARY KEY, "attempts" INTEGER NOT NULL DEFAULT 0 CHECK ("attempts">=0), "lockedUntil" TIMESTAMP(3)
);
-- Existing Rider accounts must be explicitly provisioned; no legacy credentials remain usable.
UPDATE "users" SET "passwordHash"=NULL WHERE "role"='RIDER';
UPDATE "sessions" SET "revokedAt"=CURRENT_TIMESTAMP WHERE "revokedAt" IS NULL AND "userId" IN (SELECT "id" FROM "users" WHERE "role"='RIDER');
