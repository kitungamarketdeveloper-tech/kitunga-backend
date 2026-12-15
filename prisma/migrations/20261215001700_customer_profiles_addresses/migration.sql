ALTER TABLE "customer_profiles" ADD COLUMN "email" TEXT;
ALTER TABLE "customer_addresses"
 ADD COLUMN "city" TEXT,
 ADD COLUMN "neighborhood" TEXT,
 ADD COLUMN "parcelNumber" TEXT,
 ADD COLUMN "recipientName" TEXT,
 ADD COLUMN "recipientPhone" TEXT,
 ADD COLUMN "instructions" TEXT,
 ALTER COLUMN "latitude" DROP NOT NULL,
 ALTER COLUMN "longitude" DROP NOT NULL;
-- Historical addresses are not enriched with guessed contact or geographic data.
ALTER TABLE "customer_addresses" ADD CONSTRAINT "customer_addresses_coordinate_pair"
 CHECK (("latitude" IS NULL)=("longitude" IS NULL));
ALTER TABLE "customer_addresses" ADD CONSTRAINT "customer_addresses_recipient_phone"
 CHECK ("recipientPhone" IS NULL OR "recipientPhone" ~ '^\+243[1-9][0-9]{8}$');
