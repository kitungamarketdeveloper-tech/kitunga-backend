CREATE TABLE "financial_pins" (
 "userId" TEXT PRIMARY KEY REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 "hash" TEXT NOT NULL, "attempts" INTEGER NOT NULL DEFAULT 0 CHECK ("attempts">=0),
 "lockedUntil" TIMESTAMP(3), "protectedUntil" TIMESTAMP(3), "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE TABLE "financial_pin_challenges" (
 "userId" TEXT PRIMARY KEY REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 "sessionId" TEXT NOT NULL, "phone" TEXT NOT NULL,
 "purpose" TEXT NOT NULL CHECK ("purpose" IN ('SETUP','RECOVERY')),
 "otpHash" TEXT NOT NULL, "expiresAt" TIMESTAMP(3) NOT NULL,
 "attempts" INTEGER NOT NULL DEFAULT 0 CHECK ("attempts">=0), "lockedUntil" TIMESTAMP(3)
);
CREATE TABLE "financial_authorizations" (
 "id" TEXT PRIMARY KEY, "userId" TEXT NOT NULL REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 "sessionId" TEXT NOT NULL, "tokenHash" TEXT NOT NULL UNIQUE, "intentId" TEXT NOT NULL, "destinationId" TEXT NOT NULL,
 "amountMinor" BIGINT NOT NULL CHECK ("amountMinor">0 AND "amountMinor"<=9000000000000000),
 "currency" TEXT NOT NULL CHECK ("currency" IN ('USD','CDF')), "expiresAt" TIMESTAMP(3) NOT NULL, "consumedAt" TIMESTAMP(3)
);
CREATE INDEX "financial_authorizations_userId_expiresAt_idx" ON "financial_authorizations"("userId","expiresAt");
