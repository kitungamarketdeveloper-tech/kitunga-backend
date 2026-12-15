CREATE TABLE "phone_changes" (
 "userId" TEXT PRIMARY KEY REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 "id" TEXT NOT NULL UNIQUE, "sessionId" TEXT NOT NULL,
 "oldPhone" TEXT NOT NULL, "newPhone" TEXT NOT NULL,
 "oldOtpHash" TEXT NOT NULL, "newOtpHash" TEXT NOT NULL,
 "expiresAt" TIMESTAMP(3) NOT NULL, "attempts" INTEGER NOT NULL DEFAULT 0 CHECK ("attempts">=0),
 "lockedUntil" TIMESTAMP(3),
 CHECK ("oldPhone"<>"newPhone")
);
CREATE INDEX "phone_changes_expiresAt_idx" ON "phone_changes"("expiresAt");
