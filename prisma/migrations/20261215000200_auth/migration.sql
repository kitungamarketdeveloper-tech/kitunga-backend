CREATE TABLE "users" ("id" TEXT PRIMARY KEY, "phone" TEXT NOT NULL UNIQUE, "pinHash" TEXT NOT NULL, "role" TEXT NOT NULL DEFAULT 'CUSTOMER', "active" BOOLEAN NOT NULL DEFAULT true, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE "enrollments" ("phone" TEXT PRIMARY KEY, "otpHash" TEXT NOT NULL, "expiresAt" TIMESTAMP(3) NOT NULL, "attempts" INTEGER NOT NULL DEFAULT 0, "lockedUntil" TIMESTAMP(3), "ticketHash" TEXT, "ticketExpiresAt" TIMESTAMP(3));
CREATE TABLE "sessions" ("id" TEXT PRIMARY KEY, "userId" TEXT NOT NULL REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE, "expiresAt" TIMESTAMP(3) NOT NULL, "revokedAt" TIMESTAMP(3));
CREATE INDEX "sessions_userId_idx" ON "sessions"("userId");
CREATE TABLE "refresh_tokens" ("hash" TEXT PRIMARY KEY, "sessionId" TEXT NOT NULL REFERENCES "sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE, "usedAt" TIMESTAMP(3));
CREATE INDEX "refresh_tokens_sessionId_idx" ON "refresh_tokens"("sessionId");
CREATE TABLE "pin_attempts" ("phone" TEXT PRIMARY KEY, "attempts" INTEGER NOT NULL DEFAULT 0, "lockedUntil" TIMESTAMP(3));
