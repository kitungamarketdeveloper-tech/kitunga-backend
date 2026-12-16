CREATE SEQUENCE kitunga_mission_reference_seq AS BIGINT;
CREATE TABLE "rider_missions" (
 "id" TEXT PRIMARY KEY, "reference" TEXT NOT NULL UNIQUE,
 "orderId" TEXT NOT NULL REFERENCES "farmer_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "riderId" TEXT NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "zoneCode" TEXT NOT NULL, "profileRevision" INTEGER NOT NULL CHECK ("profileRevision">0),
 "status" TEXT NOT NULL CHECK ("status" IN ('ASSIGNED','ACCEPTED','REJECTED','REVOKED')),
 "revision" INTEGER NOT NULL CHECK ("revision" BETWEEN 1 AND 2000000000), "assignedBy" TEXT NOT NULL,
 "assignedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "acceptedAt" TIMESTAMP(3), "closedAt" TIMESTAMP(3),
 "reason" TEXT, "replacesMissionId" TEXT UNIQUE,
 CHECK (("status" IN ('REJECTED','REVOKED'))=("closedAt" IS NOT NULL)),
 CHECK (("status" IN ('REJECTED','REVOKED'))=("reason" IS NOT NULL)),
 CHECK ("reason" IS NULL OR char_length(btrim("reason")) BETWEEN 5 AND 500),
 CHECK ("status"<>'ACCEPTED' OR "acceptedAt" IS NOT NULL),
 CHECK ("status" NOT IN ('ASSIGNED','REJECTED') OR "acceptedAt" IS NULL)
);
CREATE UNIQUE INDEX rider_mission_one_order ON "rider_missions"("orderId") WHERE "status" IN ('ASSIGNED','ACCEPTED');
CREATE UNIQUE INDEX rider_mission_one_rider ON "rider_missions"("riderId") WHERE "status" IN ('ASSIGNED','ACCEPTED');
CREATE INDEX "rider_missions_riderId_assignedAt_idx" ON "rider_missions"("riderId","assignedAt");
CREATE INDEX "rider_missions_orderId_assignedAt_idx" ON "rider_missions"("orderId","assignedAt");
CREATE INDEX "rider_missions_status_assignedAt_idx" ON "rider_missions"("status","assignedAt");
ALTER TABLE "rider_operations" ADD CONSTRAINT "rider_operations_currentMissionId_fkey" FOREIGN KEY ("currentMissionId") REFERENCES "rider_missions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE TABLE "mission_events" (
 "id" TEXT PRIMARY KEY, "missionId" TEXT NOT NULL REFERENCES "rider_missions"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "actorId" TEXT NOT NULL, "requestId" TEXT NOT NULL,
 "action" TEXT NOT NULL CHECK ("action" IN ('ASSIGN','ACCEPT','REJECT','REVOKE')),
 "revision" INTEGER NOT NULL CHECK ("revision" BETWEEN 1 AND 2000000000), "reason" TEXT,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE ("actorId","requestId"), UNIQUE ("missionId","revision"),
 CHECK (("action" IN ('REJECT','REVOKE'))=("reason" IS NOT NULL)),
 CHECK ("reason" IS NULL OR char_length(btrim("reason")) BETWEEN 5 AND 500)
);
CREATE TRIGGER mission_event_immutable BEFORE UPDATE OR DELETE ON "mission_events" FOR EACH ROW EXECUTE FUNCTION immutable_order_snapshot();
CREATE FUNCTION mission_transition_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Mission history is immutable'; END IF;
 IF TG_OP='INSERT' THEN
  IF NEW."status"<>'ASSIGNED' OR NEW."revision"<>1 OR NOT EXISTS(
   SELECT 1 FROM "farmer_orders" o JOIN "checkouts" c ON c.id=o."checkoutId"
   JOIN "order_preparations" p ON p."orderId"=o.id WHERE o.id=NEW."orderId" AND c.status='PAID_ESCROW' AND p.status='READY')
  THEN RAISE EXCEPTION 'Mission requires paid and ready order'; END IF;
 ELSE
  IF NEW."revision"<>OLD."revision"+1 OR NOT (
   (OLD.status='ASSIGNED' AND NEW.status IN ('ACCEPTED','REJECTED','REVOKED')) OR
   (OLD.status='ACCEPTED' AND NEW.status='REVOKED'))
   OR (to_jsonb(OLD)-'status'-'revision'-'acceptedAt'-'closedAt'-'reason') IS DISTINCT FROM (to_jsonb(NEW)-'status'-'revision'-'acceptedAt'-'closedAt'-'reason')
   OR (NEW.status<>'ACCEPTED' AND NEW."acceptedAt" IS DISTINCT FROM OLD."acceptedAt")
  THEN RAISE EXCEPTION 'Invalid mission transition'; END IF;
  IF NEW.status='ACCEPTED' AND NOT EXISTS(
   SELECT 1 FROM "farmer_orders" o JOIN "checkouts" c ON c.id=o."checkoutId"
   JOIN "order_preparations" p ON p."orderId"=o.id WHERE o.id=NEW."orderId" AND c.status='PAID_ESCROW' AND p.status='READY')
  THEN RAISE EXCEPTION 'Mission acceptance requires paid and ready order'; END IF;
 END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER mission_transition BEFORE INSERT OR UPDATE OR DELETE ON "rider_missions" FOR EACH ROW EXECUTE FUNCTION mission_transition_guard();
CREATE FUNCTION verify_mission_pointer() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE rid text; actual text; expected text;
BEGIN
 IF TG_TABLE_NAME='rider_missions' THEN rid:=NEW."riderId"; ELSE rid:=NEW."userId"; END IF;
 SELECT id INTO expected FROM "rider_missions" WHERE "riderId"=rid AND status IN ('ASSIGNED','ACCEPTED');
 SELECT "currentMissionId" INTO actual FROM "rider_operations" WHERE "userId"=rid;
 IF actual IS DISTINCT FROM expected THEN RAISE EXCEPTION 'Mission occupation mismatch'; END IF;
 RETURN NULL;
END; $$;
CREATE CONSTRAINT TRIGGER mission_pointer_consistency AFTER INSERT OR UPDATE ON "rider_missions" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION verify_mission_pointer();
CREATE CONSTRAINT TRIGGER rider_pointer_consistency AFTER INSERT OR UPDATE ON "rider_operations" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION verify_mission_pointer();
CREATE FUNCTION verify_mission_event() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE m record; action_value text;
BEGIN
 IF TG_TABLE_NAME='rider_missions' THEN SELECT * INTO m FROM "rider_missions" WHERE id=NEW.id;
 ELSE SELECT * INTO m FROM "rider_missions" WHERE id=NEW."missionId"; END IF;
 SELECT action INTO action_value FROM "mission_events" WHERE "missionId"=m.id AND revision=m.revision;
 IF action_value IS DISTINCT FROM (CASE m.status WHEN 'ASSIGNED' THEN 'ASSIGN' WHEN 'ACCEPTED' THEN 'ACCEPT' WHEN 'REJECTED' THEN 'REJECT' ELSE 'REVOKE' END) THEN RAISE EXCEPTION 'Mission event mismatch'; END IF;
 RETURN NULL;
END; $$;
CREATE CONSTRAINT TRIGGER mission_event_consistency AFTER INSERT OR UPDATE ON "rider_missions" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION verify_mission_event();
CREATE CONSTRAINT TRIGGER mission_event_state AFTER INSERT ON "mission_events" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION verify_mission_event();
CREATE FUNCTION prevent_preparation_during_mission() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM "rider_missions" WHERE "orderId"=NEW."orderId" AND status IN ('ASSIGNED','ACCEPTED'))
 THEN RAISE EXCEPTION 'Revoke the active mission before changing preparation'; END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER preparation_mission_guard BEFORE INSERT OR UPDATE ON "order_preparations" FOR EACH ROW EXECUTE FUNCTION prevent_preparation_during_mission();
