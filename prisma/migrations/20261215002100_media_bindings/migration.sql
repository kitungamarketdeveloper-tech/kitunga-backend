ALTER TABLE "media" DROP CONSTRAINT "media_purpose_check";
ALTER TABLE "media" ADD CONSTRAINT "media_purpose_check" CHECK ("purpose" IN ('PROFILE','PRODUCT','KYC','CATEGORY','BANNER'));
CREATE INDEX "media_status_updatedAt_idx" ON "media"("status","updatedAt");
CREATE TABLE "media_bindings" (
 "id" TEXT PRIMARY KEY, "kind" TEXT NOT NULL CHECK ("kind" IN ('PROFILE','CATEGORY','BANNER')),
 "targetId" TEXT NOT NULL, "mediaId" TEXT NOT NULL REFERENCES "media"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "position" INTEGER NOT NULL DEFAULT 0 CHECK ("position">=0 AND "position"<=1000),
 "title" TEXT, "active" BOOLEAN NOT NULL DEFAULT true,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
 UNIQUE ("kind","targetId")
);
CREATE INDEX "media_bindings_mediaId_idx" ON "media_bindings"("mediaId");
CREATE INDEX "media_bindings_kind_active_position_idx" ON "media_bindings"("kind","active","position");
