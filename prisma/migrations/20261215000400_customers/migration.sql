CREATE TABLE "customer_profiles" (
 "userId" TEXT PRIMARY KEY REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 "firstName" TEXT NOT NULL, "lastName" TEXT NOT NULL,
 "businessName" TEXT, "businessType" TEXT,
 "language" TEXT NOT NULL DEFAULT 'fr' CHECK ("language" IN ('fr','ln','sw')),
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
 CHECK (("businessName" IS NULL) = ("businessType" IS NULL))
);
CREATE TABLE "customer_addresses" (
 "id" TEXT PRIMARY KEY, "customerId" TEXT NOT NULL REFERENCES "customer_profiles"("userId") ON DELETE CASCADE ON UPDATE CASCADE,
 "label" TEXT NOT NULL, "commune" TEXT NOT NULL, "street" TEXT NOT NULL, "landmark" TEXT,
 "latitude" DOUBLE PRECISION NOT NULL CHECK ("latitude" BETWEEN -90 AND 90),
 "longitude" DOUBLE PRECISION NOT NULL CHECK ("longitude" BETWEEN -180 AND 180),
 "isDefault" BOOLEAN NOT NULL DEFAULT false,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE INDEX "customer_addresses_customerId_idx" ON "customer_addresses"("customerId");
CREATE UNIQUE INDEX "customer_addresses_one_default" ON "customer_addresses"("customerId") WHERE "isDefault";
CREATE INDEX "customer_addresses_geo_idx" ON "customer_addresses" USING GIST ((ST_SetSRID(ST_MakePoint("longitude", "latitude"),4326)::geography));
