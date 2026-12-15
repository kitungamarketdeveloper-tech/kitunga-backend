ALTER TABLE "sessions" ADD COLUMN "mfaVerifiedAt" TIMESTAMP(3);
CREATE TABLE "admin_identities" (
 "userId" TEXT PRIMARY KEY REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "email" TEXT NOT NULL UNIQUE CHECK ("email"=LOWER("email")),
 "firstName" TEXT NOT NULL, "lastName" TEXT NOT NULL,
 "provisionedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "activatedAt" TIMESTAMP(3), "totpEncrypted" TEXT, "lastTotpStep" BIGINT,
 CHECK (("activatedAt" IS NULL AND "totpEncrypted" IS NULL AND "lastTotpStep" IS NULL) OR
 ("activatedAt" IS NOT NULL AND "totpEncrypted" IS NOT NULL AND "lastTotpStep" IS NOT NULL))
);
CREATE TABLE "admin_challenges" (
 "userId" TEXT NOT NULL REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 "purpose" TEXT NOT NULL CHECK ("purpose" IN ('ACTIVATION','RECOVERY','LOGIN')),
 "otpHash" TEXT, "expiresAt" TIMESTAMP(3) NOT NULL,
 "attempts" INTEGER NOT NULL DEFAULT 0 CHECK ("attempts">=0), "lockedUntil" TIMESTAMP(3),
 "ticketHash" TEXT, "ticketExpiresAt" TIMESTAMP(3), "setupEncrypted" TEXT,
 PRIMARY KEY ("userId","purpose")
);
CREATE TABLE "admin_login_attempts" (
 "email" TEXT PRIMARY KEY CHECK ("email"=LOWER("email")),
 "attempts" INTEGER NOT NULL DEFAULT 0 CHECK ("attempts">=0"), "lockedUntil" TIMESTAMP(3)
);
UPDATE "users" SET "passwordHash"=NULL WHERE "role"='ADMIN';
UPDATE "sessions" SET "revokedAt"=CURRENT_TIMESTAMP WHERE "revokedAt" IS NULL AND "userId" IN (SELECT "id" FROM "users" WHERE "role"='ADMIN');
