CREATE TABLE "partner_profiles" (
 "userId" TEXT NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "role" TEXT NOT NULL CHECK ("role" IN ('FARMER','RIDER')),
 "firstName" TEXT NOT NULL, "lastName" TEXT NOT NULL, "commune" TEXT NOT NULL, "address" TEXT NOT NULL,
 "latitude" DOUBLE PRECISION NOT NULL CHECK ("latitude" BETWEEN -90 AND 90),
 "longitude" DOUBLE PRECISION NOT NULL CHECK ("longitude" BETWEEN -180 AND 180),
 "farmName" TEXT, "vehicleType" TEXT, "vehiclePlate" TEXT, "payoutPhone" TEXT, "payoutOperator" TEXT,
 "revision" INTEGER NOT NULL DEFAULT 1 CHECK ("revision" > 0),
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
 PRIMARY KEY ("userId", "role"),
 CHECK (("role" = 'FARMER' AND "farmName" IS NOT NULL AND "vehicleType" IS NULL AND "vehiclePlate" IS NULL AND "payoutPhone" IS NOT NULL AND "payoutOperator" IS NOT NULL) OR ("role" = 'RIDER' AND "farmName" IS NULL AND "vehicleType" IS NOT NULL AND "payoutPhone" IS NULL AND "payoutOperator" IS NULL)),
 CHECK ("payoutPhone" IS NULL OR "payoutPhone" ~ '^\+243[0-9]{9}$'),
 CHECK ("payoutOperator" IS NULL OR "payoutOperator" IN ('MPESA','ORANGE_MONEY','AIRTEL_MONEY')),
 CHECK ("vehicleType" IS NULL OR "vehicleType" IN ('MOTORCYCLE','BICYCLE','CAR','OTHER'))
);
CREATE INDEX "partner_profiles_role_createdAt_idx" ON "partner_profiles"("role", "createdAt");
CREATE TABLE "kyc_requests" (
 "id" TEXT PRIMARY KEY, "userId" TEXT NOT NULL, "role" TEXT NOT NULL, "revision" INTEGER NOT NULL CHECK ("revision" > 0),
 "status" TEXT NOT NULL DEFAULT 'PENDING' CHECK ("status" IN ('PENDING','APPROVED','REJECTED','SUPERSEDED')),
 "evidenceReference" TEXT NOT NULL, "profileSnapshot" JSONB NOT NULL, "reviewedBy" TEXT, "reviewedAt" TIMESTAMP(3), "reviewReason" TEXT,
 "payoutVerified" BOOLEAN NOT NULL DEFAULT false, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY ("userId", "role") REFERENCES "partner_profiles"("userId", "role") ON DELETE RESTRICT ON UPDATE CASCADE,
 CHECK (NOT "payoutVerified" OR ("role" = 'FARMER' AND "status" = 'APPROVED')),
 CHECK (("status" IN ('APPROVED','REJECTED')) = ("reviewedBy" IS NOT NULL AND "reviewedAt" IS NOT NULL AND "reviewReason" IS NOT NULL))
);
CREATE INDEX "kyc_requests_userId_role_createdAt_idx" ON "kyc_requests"("userId", "role", "createdAt");
CREATE INDEX "kyc_requests_status_createdAt_idx" ON "kyc_requests"("status", "createdAt");
CREATE UNIQUE INDEX "kyc_one_pending" ON "kyc_requests"("userId", "role") WHERE "status" = 'PENDING';
