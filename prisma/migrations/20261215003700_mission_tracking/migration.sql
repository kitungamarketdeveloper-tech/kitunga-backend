CREATE TABLE mission_tracking_points (
 id BIGSERIAL PRIMARY KEY,
 "missionId" TEXT NOT NULL REFERENCES rider_missions(id) ON DELETE RESTRICT ON UPDATE CASCADE,
 latitude DOUBLE PRECISION NOT NULL CHECK (latitude BETWEEN -90 AND 90),
 longitude DOUBLE PRECISION NOT NULL CHECK (longitude BETWEEN -180 AND 180),
 accuracy DOUBLE PRECISION CHECK (accuracy BETWEEN 0 AND 10000),
 "observedAt" TIMESTAMP(3) NOT NULL, "receivedAt" TIMESTAMP(3) NOT NULL,
 UNIQUE ("missionId","observedAt"),
 CHECK ("observedAt" BETWEEN "receivedAt"-INTERVAL '60 seconds' AND "receivedAt"+INTERVAL '15 seconds')
);
CREATE INDEX "mission_tracking_points_receivedAt_idx" ON mission_tracking_points("receivedAt");
CREATE FUNCTION record_mission_tracking() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW."currentMissionId" IS NOT NULL AND NEW."locationObservedAt" IS NOT NULL
 AND NEW."locationReceivedAt" IS NOT NULL AND NEW."lastLatitude" IS NOT NULL AND NEW."lastLongitude" IS NOT NULL
 AND NEW."locationObservedAt" IS DISTINCT FROM OLD."locationObservedAt"
 AND EXISTS (SELECT 1 FROM rider_missions m JOIN farmer_orders o ON o.id=m."orderId" JOIN checkouts c ON c.id=o."checkoutId"
 WHERE m.id=NEW."currentMissionId" AND m."riderId"=NEW."userId"
 AND m.status IN ('EN_ROUTE_PICKUP','AT_PICKUP','PICKUP_ACKNOWLEDGED','COLLECTED','IN_TRANSIT','AWAITING_OTP')
 AND c.status='PAID_ESCROW' AND NEW."locationObservedAt">=m."acceptedAt")
 THEN
 INSERT INTO mission_tracking_points("missionId",latitude,longitude,accuracy,"observedAt","receivedAt")
 VALUES(NEW."currentMissionId",NEW."lastLatitude",NEW."lastLongitude",NEW."lastAccuracy",NEW."locationObservedAt",NEW."locationReceivedAt")
 ON CONFLICT ("missionId","observedAt") DO NOTHING;
 END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER record_mission_tracking_point AFTER UPDATE ON rider_operations FOR EACH ROW EXECUTE FUNCTION record_mission_tracking();
