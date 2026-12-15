ALTER TABLE "sessions" ADD COLUMN "createdAt" TIMESTAMP(3);
ALTER TABLE "sessions" ADD COLUMN "lastSeenAt" TIMESTAMP(3);
ALTER TABLE "sessions" ADD COLUMN "originIp" TEXT;
ALTER TABLE "sessions" ADD COLUMN "userAgent" TEXT;
CREATE INDEX "sessions_userId_lastSeenAt_idx" ON "sessions"("userId","lastSeenAt");
CREATE TABLE "login_events" (
 "id" TEXT PRIMARY KEY, "userId" TEXT, "role" TEXT NOT NULL CHECK ("role" IN ('CUSTOMER','FARMER','RIDER','ADMIN')),
 "outcome" TEXT NOT NULL CHECK ("outcome" IN ('SUCCESS','FAILED','LOCKED','MFA_REQUIRED','REPLAY')),
 "stage" TEXT NOT NULL CHECK ("stage" IN ('ENROLL','PIN','PASSWORD','MFA','REFRESH')),
 "identifierHash" TEXT, "originIp" TEXT, "userAgent" TEXT, "sessionId" TEXT,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "login_events_createdAt_idx" ON "login_events"("createdAt");
CREATE INDEX "login_events_userId_createdAt_idx" ON "login_events"("userId","createdAt");
CREATE INDEX "login_events_role_outcome_createdAt_idx" ON "login_events"("role","outcome","createdAt");
