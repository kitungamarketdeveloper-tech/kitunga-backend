ALTER TABLE "stock_movements" ADD COLUMN "adjustmentKey" TEXT;
CREATE UNIQUE INDEX "stock_movements_productId_adjustmentKey_key" ON "stock_movements"("productId","adjustmentKey");
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_adjustment_key_kind" CHECK ("adjustmentKey" IS NULL OR "kind"='ADJUST');
ALTER TABLE "stock_reservations" ADD COLUMN "settledAt" TIMESTAMP(3);
ALTER TABLE "stock_reservations" ADD CONSTRAINT "stock_active_not_settled" CHECK ("status"<>'ACTIVE' OR "settledAt" IS NULL);
-- Historical terminal reservations retain unknown settlement timestamps.
CREATE FUNCTION enforce_stock_reservation_transition() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Reservation history cannot be deleted'; END IF;
 IF OLD."status"<>'ACTIVE' OR NEW."status" NOT IN ('RELEASED','CONSUMED','EXPIRED')
 OR NEW."settledAt" IS NULL OR NEW."id" IS DISTINCT FROM OLD."id"
 OR NEW."productId" IS DISTINCT FROM OLD."productId" OR NEW."reference" IS DISTINCT FROM OLD."reference"
 OR NEW."quantity" IS DISTINCT FROM OLD."quantity" OR NEW."expiresAt" IS DISTINCT FROM OLD."expiresAt"
 OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt" THEN
  RAISE EXCEPTION 'Invalid stock reservation transition';
 END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER stock_reservations_transition BEFORE UPDATE OR DELETE ON "stock_reservations"
 FOR EACH ROW EXECUTE FUNCTION enforce_stock_reservation_transition();
ALTER TABLE "inventory" ADD CONSTRAINT "inventory_max_balance" CHECK ("physical"<=2000000000 AND "lowThreshold"<=2000000000);
-- Fail rather than silently repair pre-existing discrepancies.
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM "inventory" i WHERE i."reserved" <>
  COALESCE((SELECT sum(r."quantity") FROM "stock_reservations" r WHERE r."productId"=i."productId" AND r."status"='ACTIVE'),0))
 THEN RAISE EXCEPTION 'Existing reserved balance does not match active reservations'; END IF;
END $$;
CREATE FUNCTION verify_reserved_balance() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE product_key text; balance integer; held bigint;
BEGIN
 product_key := NEW."productId";
 SELECT "reserved" INTO balance FROM "inventory" WHERE "productId"=product_key FOR UPDATE;
 SELECT COALESCE(sum("quantity"),0) INTO held FROM "stock_reservations" WHERE "productId"=product_key AND "status"='ACTIVE';
 IF balance IS NULL OR balance<>held THEN RAISE EXCEPTION 'Reserved balance mismatch for %',product_key; END IF;
 RETURN NULL;
END; $$;
CREATE CONSTRAINT TRIGGER inventory_reserved_consistency AFTER INSERT OR UPDATE ON "inventory"
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION verify_reserved_balance();
CREATE CONSTRAINT TRIGGER reservation_reserved_consistency AFTER INSERT OR UPDATE ON "stock_reservations"
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION verify_reserved_balance();
