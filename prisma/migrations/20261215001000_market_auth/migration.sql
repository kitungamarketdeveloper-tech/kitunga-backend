ALTER TABLE "customer_profiles" ADD COLUMN "displayName" TEXT;
ALTER TABLE "customer_profiles" ALTER COLUMN "firstName" DROP NOT NULL, ALTER COLUMN "lastName" DROP NOT NULL;
UPDATE "customer_profiles" SET "displayName" = NULLIF(BTRIM(CONCAT_WS(' ', "firstName", "lastName")), '');
CREATE TABLE "pin_recoveries" (
 "phone" TEXT PRIMARY KEY,
 "userId" TEXT NOT NULL REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 "otpHash" TEXT NOT NULL, "expiresAt" TIMESTAMP(3) NOT NULL,
 "attempts" INTEGER NOT NULL DEFAULT 0 CHECK ("attempts" >= 0),
 "lockedUntil" TIMESTAMP(3), "ticketHash" TEXT, "ticketExpiresAt" TIMESTAMP(3)
);
CREATE INDEX "pin_recoveries_userId_idx" ON "pin_recoveries"("userId");
-- Retire les sessions de l'ancien parcours PIN pour les autres rôles.
UPDATE "sessions" SET "revokedAt"=CURRENT_TIMESTAMP WHERE "revokedAt" IS NULL AND "userId" IN (SELECT "id" FROM "users" WHERE "role" <> 'CUSTOMER');
