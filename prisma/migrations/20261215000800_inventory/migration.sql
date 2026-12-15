CREATE TABLE "inventory" (
 "productId" TEXT PRIMARY KEY REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "physical" INTEGER NOT NULL DEFAULT 0, "reserved" INTEGER NOT NULL DEFAULT 0,
 "lowThreshold" INTEGER NOT NULL DEFAULT 0, "updatedAt" TIMESTAMP(3) NOT NULL,
 CHECK ("physical" >= 0 AND "reserved" >= 0 AND "reserved" <= "physical" AND "lowThreshold" >= 0)
);
CREATE TABLE "stock_movements" (
 "id" TEXT PRIMARY KEY, "productId" TEXT NOT NULL REFERENCES "inventory"("productId") ON DELETE RESTRICT ON UPDATE CASCADE,
 "actorId" TEXT, "kind" TEXT NOT NULL CHECK ("kind" IN ('ADJUST','RESERVE','RELEASE','CONSUME','EXPIRE')),
 "physicalDelta" INTEGER NOT NULL, "reservedDelta" INTEGER NOT NULL,
 "physicalAfter" INTEGER NOT NULL, "reservedAfter" INTEGER NOT NULL, "reason" TEXT NOT NULL,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CHECK ("physicalAfter" >= "reservedAfter" AND "reservedAfter" >= 0)
);
CREATE INDEX "stock_movements_productId_createdAt_idx" ON "stock_movements"("productId","createdAt");
CREATE TABLE "stock_reservations" (
 "id" TEXT PRIMARY KEY, "productId" TEXT NOT NULL REFERENCES "inventory"("productId") ON DELETE RESTRICT ON UPDATE CASCADE,
 "reference" TEXT NOT NULL UNIQUE, "quantity" INTEGER NOT NULL CHECK ("quantity" > 0),
 "status" TEXT NOT NULL DEFAULT 'ACTIVE' CHECK ("status" IN ('ACTIVE','RELEASED','CONSUMED','EXPIRED')),
 "expiresAt" TIMESTAMP(3) NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "stock_reservations_status_expiresAt_idx" ON "stock_reservations"("status","expiresAt");
CREATE INDEX "stock_reservations_productId_status_idx" ON "stock_reservations"("productId","status");
CREATE FUNCTION reject_stock_movement_mutation() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Stock movements are append-only'; END; $$;
CREATE TRIGGER stock_movements_immutable BEFORE UPDATE OR DELETE ON "stock_movements" FOR EACH ROW EXECUTE FUNCTION reject_stock_movement_mutation();
