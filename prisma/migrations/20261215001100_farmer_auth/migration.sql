ALTER TABLE "users" ADD COLUMN "passwordHash" TEXT;
CREATE TABLE "farmer_identities" (
 "userId" TEXT PRIMARY KEY REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 "firstName" TEXT NOT NULL, "lastName" TEXT NOT NULL, "farmName" TEXT NOT NULL,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO "farmer_identities" ("userId","firstName","lastName","farmName")
SELECT p."userId",p."firstName",p."lastName",p."farmName" FROM "partner_profiles" p
JOIN "users" u ON u."id"=p."userId" WHERE p."role"='FARMER' AND u."role"='FARMER' AND p."farmName" IS NOT NULL;
CREATE TABLE "farmer_challenges" (
 "phone" TEXT NOT NULL, "purpose" TEXT NOT NULL CHECK ("purpose" IN ('ENROLL','RECOVERY')),
 "userId" TEXT REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 "otpHash" TEXT NOT NULL, "expiresAt" TIMESTAMP(3) NOT NULL,
 "attempts" INTEGER NOT NULL DEFAULT 0 CHECK ("attempts" >= 0),
 "lockedUntil" TIMESTAMP(3), "ticketHash" TEXT, "ticketExpiresAt" TIMESTAMP(3),
 PRIMARY KEY ("phone","purpose"),
 CHECK (("purpose"='ENROLL' AND "userId" IS NULL) OR ("purpose"='RECOVERY' AND "userId" IS NOT NULL))
);
CREATE INDEX "farmer_challenges_userId_idx" ON "farmer_challenges"("userId");
CREATE TABLE "farmer_login_attempts" (
 "phone" TEXT PRIMARY KEY, "attempts" INTEGER NOT NULL DEFAULT 0 CHECK ("attempts" >= 0),
 "lockedUntil" TIMESTAMP(3)
);
