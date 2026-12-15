CREATE TABLE "media" (
 "id" TEXT PRIMARY KEY, "ownerId" TEXT NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "purpose" TEXT NOT NULL CHECK ("purpose" IN ('PROFILE','PRODUCT','KYC')),
 "bucket" TEXT NOT NULL, "key" TEXT NOT NULL UNIQUE,
 "mime" TEXT NOT NULL CHECK ("mime" IN ('image/jpeg','image/png','image/webp','application/pdf')),
 "size" INTEGER NOT NULL CHECK ("size" BETWEEN 1 AND 10485760),
 "sha256" TEXT NOT NULL CHECK ("sha256" ~ '^[0-9a-f]{64}$'),
 "status" TEXT NOT NULL DEFAULT 'PENDING' CHECK ("status" IN ('PENDING','READY','DELETING','DELETED')),
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
 CHECK ("purpose" = 'KYC' OR "mime" <> 'application/pdf')
);
CREATE INDEX "media_ownerId_status_idx" ON "media"("ownerId","status");
