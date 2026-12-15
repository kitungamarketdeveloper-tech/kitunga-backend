ALTER TABLE "partner_profiles" ADD COLUMN "catalogEligible" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "products" ADD COLUMN "publishedAt" TIMESTAMP(3), ADD COLUMN "moderationReason" TEXT;
-- Recompute the read-model in the same transaction as KYC/revision mutations.
CREATE FUNCTION sync_catalog_eligibility() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 NEW."catalogEligible" := NEW."role"='FARMER' AND EXISTS (
  SELECT 1 FROM "kyc_requests" k WHERE k."userId"=NEW."userId" AND k."role"='FARMER'
  AND k."revision"=NEW."revision" AND k."policyVersion"=2 AND k."status"='APPROVED'
 );
 RETURN NEW;
END; $$;
CREATE TRIGGER partner_catalog_eligibility BEFORE INSERT OR UPDATE ON "partner_profiles"
 FOR EACH ROW EXECUTE FUNCTION sync_catalog_eligibility();
CREATE FUNCTION sync_catalog_after_kyc() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP<>'INSERT' THEN
  UPDATE "partner_profiles" SET "catalogEligible"=false WHERE "userId"=OLD."userId" AND "role"=OLD."role";
 END IF;
 IF TG_OP<>'DELETE' THEN
  UPDATE "partner_profiles" SET "catalogEligible"=false WHERE "userId"=NEW."userId" AND "role"=NEW."role";
 END IF;
 RETURN NULL;
END; $$;
CREATE TRIGGER kyc_catalog_eligibility AFTER INSERT OR UPDATE OR DELETE ON "kyc_requests"
 FOR EACH ROW EXECUTE FUNCTION sync_catalog_after_kyc();
UPDATE "partner_profiles" SET "catalogEligible"=false;
-- Legacy publication timestamps are unknown. Preserve rows, images, prices and stock;
-- require explicit publication for all previously active products.
UPDATE "products" SET "active"=false WHERE "active";
ALTER TABLE "products" ADD CONSTRAINT "products_publication_state" CHECK (NOT "active" OR ("publishedAt" IS NOT NULL AND NOT "blocked"));
-- Retain old galleries for editing; newly inserted associations must use positions 0–4.
ALTER TABLE "product_images" ADD CONSTRAINT "product_images_five_limit" CHECK ("position" BETWEEN 0 AND 4) NOT VALID;
