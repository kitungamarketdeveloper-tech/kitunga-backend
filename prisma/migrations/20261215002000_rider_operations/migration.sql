CREATE TABLE "rider_operations" (
 "userId" TEXT PRIMARY KEY REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "zone" TEXT, "available" BOOLEAN NOT NULL DEFAULT false, "availabilityChangedAt" TIMESTAMP(3),
 "currentMissionId" TEXT UNIQUE,
 "lastLatitude" DOUBLE PRECISION CHECK ("lastLatitude" BETWEEN -90 AND 90),
 "lastLongitude" DOUBLE PRECISION CHECK ("lastLongitude" BETWEEN -180 AND 180),
 "lastAccuracy" DOUBLE PRECISION CHECK ("lastAccuracy">=0 AND "lastAccuracy"<=10000),
 "locationObservedAt" TIMESTAMP(3), "locationReceivedAt" TIMESTAMP(3),
 "updatedAt" TIMESTAMP(3) NOT NULL,
 CHECK (("lastLatitude" IS NULL)=("lastLongitude" IS NULL)),
 CHECK (("lastLatitude" IS NULL)=("locationObservedAt" IS NULL)),
 CHECK (("lastLatitude" IS NULL)=("locationReceivedAt" IS NULL)),
 CHECK ("lastLatitude" IS NOT NULL OR "lastAccuracy" IS NULL),
 CHECK (NOT "available" OR "zone" IS NOT NULL)
);
CREATE INDEX "rider_operations_zone_available_idx" ON "rider_operations"("zone","available");
