CREATE EXTENSION IF NOT EXISTS postgis;

-- All callers use longitude first (x), latitude second (y), WGS84.
-- Null and invalid pairs never become a fabricated location.
CREATE FUNCTION kitunga_geography(lon double precision, lat double precision)
RETURNS geography LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
 SELECT CASE WHEN lon BETWEEN -180 AND 180 AND lat BETWEEN -90 AND 90
 THEN ST_SetSRID(ST_MakePoint(lon,lat),4326)::geography ELSE NULL END
$$;

CREATE FUNCTION kitunga_snapshot_geography(snapshot jsonb)
RETURNS geography LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
 SELECT CASE WHEN jsonb_typeof(snapshot->'longitude')='number'
              AND jsonb_typeof(snapshot->'latitude')='number'
 THEN CASE WHEN (snapshot->>'longitude')::numeric BETWEEN -180 AND 180
             AND (snapshot->>'latitude')::numeric BETWEEN -90 AND 90
 THEN kitunga_geography((snapshot->>'longitude')::double precision,(snapshot->>'latitude')::double precision)
 ELSE NULL END ELSE NULL END
$$;

-- Spatial indexes for the current operational points. Freshness, status and
-- authorization remain separate business predicates.
CREATE INDEX "customer_addresses_geography_gist" ON "customer_addresses"
 USING gist (kitunga_geography("longitude","latitude"))
 WHERE "longitude" IS NOT NULL AND "latitude" IS NOT NULL;
CREATE INDEX "farmer_pickup_geography_gist" ON "partner_profiles"
 USING gist (kitunga_geography("longitude","latitude"))
 WHERE "role"='FARMER' AND "longitude" IS NOT NULL AND "latitude" IS NOT NULL;
CREATE INDEX "rider_last_geography_gist" ON "rider_operations"
 USING gist (kitunga_geography("lastLongitude","lastLatitude"))
 WHERE "lastLongitude" IS NOT NULL AND "lastLatitude" IS NOT NULL;

-- A read model over immutable order snapshots, including orders from alpha.26.
-- No second copy of private coordinates and no invented distance for missing GPS.
CREATE VIEW "kitunga_order_geo" AS
 SELECT o."id" AS "orderId",o."checkoutId",o."farmerId",o."reference",
  (p.pickup IS NOT NULL) AS "pickupReady",
  (p.delivery IS NOT NULL) AS "deliveryReady",
  CASE WHEN p.pickup IS NULL OR p.delivery IS NULL THEN NULL
       ELSE round(ST_Distance(p.pickup,p.delivery,true))::integer END AS "distanceMeters"
 FROM "farmer_orders" o JOIN "checkouts" c ON c."id"=o."checkoutId"
 CROSS JOIN LATERAL (
  SELECT kitunga_snapshot_geography(o."pickupSnapshot") AS pickup,
         kitunga_snapshot_geography(c."deliverySnapshot") AS delivery
 ) p;
