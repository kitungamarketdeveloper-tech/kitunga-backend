ALTER TABLE "partner_profiles"
 ADD COLUMN "farmDescription" TEXT,
 ADD COLUMN "pickupCity" TEXT,
 ADD COLUMN "pickupLandmark" TEXT,
 ADD COLUMN "pickupInstructions" TEXT,
 ALTER COLUMN "latitude" DROP NOT NULL,
 ALTER COLUMN "longitude" DROP NOT NULL;

-- Replace only the original composite role/field constraint. Its generated name is not contractual.
DO $$
DECLARE constraint_name text;
DECLARE found_count integer;
BEGIN
 SELECT count(*),min(conname) INTO found_count,constraint_name FROM pg_constraint
 WHERE conrelid='partner_profiles'::regclass AND contype='c'
 AND strpos(pg_get_constraintdef(oid),'"farmName"')>0
 AND strpos(pg_get_constraintdef(oid),'"vehicleType"')>0
 AND strpos(pg_get_constraintdef(oid),'"payoutPhone"')>0;
 IF found_count<>1 THEN RAISE EXCEPTION 'Expected exactly one legacy partner role constraint, found %',found_count; END IF;
 EXECUTE format('ALTER TABLE "partner_profiles" DROP CONSTRAINT %I',constraint_name);
END $$;

ALTER TABLE "partner_profiles" ADD CONSTRAINT "partner_profiles_role_fields_v2" CHECK (
 ("role"='FARMER' AND "farmName" IS NOT NULL AND "vehicleType" IS NULL AND "vehiclePlate" IS NULL
 AND (("payoutPhone" IS NULL)=("payoutOperator" IS NULL))) OR
 ("role"='RIDER' AND "farmName" IS NULL AND "vehicleType" IS NOT NULL AND "payoutPhone" IS NULL AND "payoutOperator" IS NULL
 AND "farmDescription" IS NULL AND "pickupCity" IS NULL AND "pickupLandmark" IS NULL AND "pickupInstructions" IS NULL
 AND "latitude" IS NOT NULL AND "longitude" IS NOT NULL)
);
ALTER TABLE "partner_profiles" ADD CONSTRAINT "partner_profiles_coordinates_pair" CHECK (("latitude" IS NULL)=("longitude" IS NULL));
-- No city, location or payout details are inferred for old accounts.
-- Synchronize initial identity with the existing professional profile where present.
INSERT INTO "farmer_identities" ("userId","firstName","lastName","farmName")
 SELECT p."userId",p."firstName",p."lastName",p."farmName"
 FROM "partner_profiles" p JOIN "users" u ON u."id"=p."userId"
 WHERE p."role"='FARMER' AND u."role"='FARMER' AND p."farmName" IS NOT NULL
 ON CONFLICT ("userId") DO UPDATE SET "firstName"=EXCLUDED."firstName","lastName"=EXCLUDED."lastName","farmName"=EXCLUDED."farmName";
