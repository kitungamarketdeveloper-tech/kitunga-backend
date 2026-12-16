CREATE TABLE "delivery_zones" (
 "id" TEXT PRIMARY KEY, "code" TEXT NOT NULL UNIQUE, "name" TEXT NOT NULL, "polygon" JSONB NOT NULL,
 "priority" INTEGER NOT NULL CHECK ("priority" BETWEEN 0 AND 10000),
 "active" BOOLEAN NOT NULL DEFAULT false, "revision" INTEGER NOT NULL DEFAULT 1 CHECK ("revision">0),
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE FUNCTION kitunga_zone_geometry(p jsonb) RETURNS geometry LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
 SELECT ST_SetSRID(ST_GeomFromGeoJSON(p::text),4326)
$$;
ALTER TABLE "delivery_zones" ADD CONSTRAINT "delivery_zone_valid_polygon" CHECK (
 GeometryType(kitunga_zone_geometry("polygon"))='POLYGON'
 AND ST_IsValid(kitunga_zone_geometry("polygon")) AND NOT ST_IsEmpty(kitunga_zone_geometry("polygon"))
 AND ST_NPoints(kitunga_zone_geometry("polygon")) BETWEEN 4 AND 501
 AND ST_XMin(kitunga_zone_geometry("polygon"))>=-180 AND ST_XMax(kitunga_zone_geometry("polygon"))<=180
 AND ST_YMin(kitunga_zone_geometry("polygon"))>=-90 AND ST_YMax(kitunga_zone_geometry("polygon"))<=90
 AND ST_XMax(kitunga_zone_geometry("polygon"))-ST_XMin(kitunga_zone_geometry("polygon"))<180
);
CREATE INDEX "delivery_zone_geometry_gist" ON "delivery_zones" USING gist (kitunga_zone_geometry("polygon")) WHERE "active";
CREATE TABLE "delivery_tariffs" (
 "id" TEXT PRIMARY KEY, "originZoneId" TEXT NOT NULL REFERENCES "delivery_zones"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "destinationZoneId" TEXT NOT NULL REFERENCES "delivery_zones"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "segment" TEXT NOT NULL CHECK ("segment" IN ('B2C','B2B')), "currency" TEXT NOT NULL CHECK ("currency" IN ('USD','CDF')),
 "fixedFee" BIGINT NOT NULL CHECK ("fixedFee" BETWEEN 0 AND 9000000000000000),
 "perKmFee" BIGINT NOT NULL CHECK ("perKmFee" BETWEEN 0 AND 9000000000000000),
 "minFee" BIGINT NOT NULL CHECK ("minFee" BETWEEN 0 AND 9000000000000000),
 "maxFee" BIGINT CHECK ("maxFee" BETWEEN "minFee" AND 9000000000000000),
 "maxDistanceMeters" INTEGER NOT NULL CHECK ("maxDistanceMeters" BETWEEN 1 AND 20000000),
 "current" BOOLEAN NOT NULL DEFAULT true, "retiredAt" TIMESTAMP(3), "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CHECK ("current"=("retiredAt" IS NULL))
);
CREATE INDEX "delivery_tariffs_route_idx" ON "delivery_tariffs"("originZoneId","destinationZoneId","segment","currency");
CREATE UNIQUE INDEX "delivery_tariffs_one_current" ON "delivery_tariffs"("originZoneId","destinationZoneId","segment","currency") WHERE "current";
CREATE FUNCTION delivery_tariff_retire_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Tariff history is immutable'; END IF;
 IF NOT OLD."current" OR NEW."current" OR NEW."retiredAt" IS NULL
 OR (to_jsonb(OLD)-'current'-'retiredAt') IS DISTINCT FROM (to_jsonb(NEW)-'current'-'retiredAt')
 THEN RAISE EXCEPTION 'Invalid tariff transition'; END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER delivery_tariff_immutable BEFORE UPDATE OR DELETE ON "delivery_tariffs" FOR EACH ROW EXECUTE FUNCTION delivery_tariff_retire_only();
CREATE TABLE "delivery_quotes" (
 "checkoutId" TEXT PRIMARY KEY REFERENCES "checkouts"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "fee" BIGINT NOT NULL CHECK ("fee" BETWEEN 0 AND 9000000000000000),
 "total" BIGINT NOT NULL CHECK ("total" BETWEEN 1 AND 9000000000000000),
 "method" TEXT NOT NULL CHECK ("method"='WGS84_GEODESIC'),
 "legs" JSONB NOT NULL CHECK (jsonb_typeof("legs")='array' AND jsonb_array_length("legs")>0),
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TRIGGER delivery_quote_immutable BEFORE UPDATE OR DELETE ON "delivery_quotes" FOR EACH ROW EXECUTE FUNCTION immutable_order_snapshot();
DO $$ DECLARE c record; BEGIN
 FOR c IN SELECT conname FROM pg_constraint WHERE conrelid='checkouts'::regclass AND contype='c'
 AND (position('status' in pg_get_constraintdef(oid))>0 OR position('"deliveryFee"' in pg_get_constraintdef(oid))>0)
 LOOP EXECUTE format('ALTER TABLE "checkouts" DROP CONSTRAINT %I',c.conname); END LOOP;
END $$;
ALTER TABLE "checkouts" ADD CONSTRAINT "checkout_delivery_status" CHECK ("status" IN ('AWAITING_DELIVERY_QUOTE','DELIVERY_QUOTED','CANCELLED','EXPIRED')),
 ADD CONSTRAINT "checkout_delivery_closed" CHECK (("status" IN ('AWAITING_DELIVERY_QUOTE','DELIVERY_QUOTED'))=("closedAt" IS NULL)),
 ADD CONSTRAINT "checkout_delivery_amounts" CHECK (
 (("deliveryFee" IS NULL AND "totalAmount" IS NULL AND "status"<>'DELIVERY_QUOTED')
 OR ("deliveryFee" IS NOT NULL AND "totalAmount" IS NOT NULL AND "status"<>'AWAITING_DELIVERY_QUOTE'
 AND "deliveryFee" BETWEEN 0 AND 9000000000000000 AND "totalAmount"="subtotal"+"deliveryFee" AND "totalAmount"<=9000000000000000)));
DROP INDEX "checkouts_one_open_customer";
CREATE UNIQUE INDEX "checkouts_one_open_customer" ON "checkouts"("customerId") WHERE "status" IN ('AWAITING_DELIVERY_QUOTE','DELIVERY_QUOTED');
CREATE OR REPLACE FUNCTION checkout_close_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Checkout history is immutable'; END IF;
 IF OLD."status"='AWAITING_DELIVERY_QUOTE' AND NEW."status"='DELIVERY_QUOTED'
 AND OLD."expiresAt">CURRENT_TIMESTAMP AND
 (to_jsonb(OLD)-'status'-'deliveryFee'-'totalAmount')=(to_jsonb(NEW)-'status'-'deliveryFee'-'totalAmount')
 AND EXISTS(SELECT 1 FROM "delivery_quotes" q WHERE q."checkoutId"=NEW."id" AND q."fee"=NEW."deliveryFee" AND q."total"=NEW."totalAmount")
 THEN RETURN NEW; END IF;
 IF OLD."status" IN ('AWAITING_DELIVERY_QUOTE','DELIVERY_QUOTED') AND NEW."status" IN ('CANCELLED','EXPIRED') AND NEW."closedAt" IS NOT NULL
 AND (to_jsonb(OLD)-'status'-'closedAt')=(to_jsonb(NEW)-'status'-'closedAt') THEN RETURN NEW; END IF;
 RAISE EXCEPTION 'Invalid checkout transition';
END; $$;

CREATE FUNCTION delivery_quote_matches_checkout() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS (SELECT 1 FROM "checkouts" c WHERE c."id"=NEW."checkoutId" AND c."status" IN ('DELIVERY_QUOTED','CANCELLED','EXPIRED') AND c."deliveryFee"=NEW."fee" AND c."totalAmount"=NEW."total")
 THEN RAISE EXCEPTION 'Delivery quote and checkout mismatch'; END IF;
 RETURN NULL;
END; $$;
CREATE CONSTRAINT TRIGGER delivery_quote_consistency AFTER INSERT ON "delivery_quotes" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION delivery_quote_matches_checkout();
