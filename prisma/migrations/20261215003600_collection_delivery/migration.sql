-- Extend the operational lifecycle without enabling payment or delivery settlement.
DO $$ DECLARE c record; BEGIN
 FOR c IN SELECT conname FROM pg_constraint WHERE conrelid='rider_missions'::regclass AND contype='c' AND position('status' in pg_get_constraintdef(oid))>0
 LOOP EXECUTE format('ALTER TABLE rider_missions DROP CONSTRAINT %I',c.conname); END LOOP;
 FOR c IN SELECT conname FROM pg_constraint WHERE conrelid='mission_events'::regclass AND contype='c' AND position('action' in pg_get_constraintdef(oid))>0
 LOOP EXECUTE format('ALTER TABLE mission_events DROP CONSTRAINT %I',c.conname); END LOOP;
END $$;
ALTER TABLE rider_missions ADD CONSTRAINT mission_status_valid CHECK (status IN ('ASSIGNED','ACCEPTED','EN_ROUTE_PICKUP','AT_PICKUP','PICKUP_ACKNOWLEDGED','COLLECTED','IN_TRANSIT','AWAITING_OTP','REJECTED','REVOKED')),
 ADD CONSTRAINT mission_closed_valid CHECK ((status IN ('REJECTED','REVOKED'))=("closedAt" IS NOT NULL)),
 ADD CONSTRAINT mission_reason_valid CHECK ((status IN ('REJECTED','REVOKED'))=(reason IS NOT NULL)),
 ADD CONSTRAINT mission_acceptance_valid CHECK (status NOT IN ('ASSIGNED','REJECTED') OR "acceptedAt" IS NULL),
 ADD CONSTRAINT mission_progress_accepted CHECK (status IN ('ASSIGNED','REJECTED','REVOKED') OR "acceptedAt" IS NOT NULL);
ALTER TABLE mission_events ADD CONSTRAINT mission_action_valid CHECK (action IN ('ASSIGN','ACCEPT','REJECT','REVOKE','START_PICKUP','ARRIVE_PICKUP','ACK_PICKUP','CONFIRM_HANDOVER','START_DELIVERY','ARRIVE_DELIVERY')),
 ADD CONSTRAINT mission_action_reason CHECK ((action IN ('REJECT','REVOKE'))=(reason IS NOT NULL));
DROP INDEX rider_mission_one_order;
DROP INDEX rider_mission_one_rider;
CREATE UNIQUE INDEX rider_mission_one_order ON rider_missions("orderId") WHERE status IN ('ASSIGNED','ACCEPTED','EN_ROUTE_PICKUP','AT_PICKUP','PICKUP_ACKNOWLEDGED','COLLECTED','IN_TRANSIT','AWAITING_OTP');
CREATE UNIQUE INDEX rider_mission_one_rider ON rider_missions("riderId") WHERE status IN ('ASSIGNED','ACCEPTED','EN_ROUTE_PICKUP','AT_PICKUP','PICKUP_ACKNOWLEDGED','COLLECTED','IN_TRANSIT','AWAITING_OTP');
CREATE OR REPLACE FUNCTION mission_transition_guard() RETURNS trigger LANGUAGE plpgsql AS $$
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
   (OLD.status='ACCEPTED' AND NEW.status IN ('REVOKED','EN_ROUTE_PICKUP')) OR
   (OLD.status='EN_ROUTE_PICKUP' AND NEW.status IN ('REVOKED','AT_PICKUP')) OR
   (OLD.status='AT_PICKUP' AND NEW.status IN ('REVOKED','PICKUP_ACKNOWLEDGED')) OR
   (OLD.status='PICKUP_ACKNOWLEDGED' AND NEW.status='COLLECTED') OR
   (OLD.status='COLLECTED' AND NEW.status='IN_TRANSIT') OR
   (OLD.status='IN_TRANSIT' AND NEW.status='AWAITING_OTP'))
   OR (to_jsonb(OLD)-'status'-'revision'-'acceptedAt'-'closedAt'-'reason') IS DISTINCT FROM (to_jsonb(NEW)-'status'-'revision'-'acceptedAt'-'closedAt'-'reason')
   OR (NEW.status<>'ACCEPTED' AND NEW."acceptedAt" IS DISTINCT FROM OLD."acceptedAt")
  THEN RAISE EXCEPTION 'Invalid mission transition'; END IF;
  IF NEW.status IN ('ACCEPTED','EN_ROUTE_PICKUP','AT_PICKUP','PICKUP_ACKNOWLEDGED','COLLECTED','IN_TRANSIT','AWAITING_OTP') AND NOT EXISTS(
   SELECT 1 FROM "farmer_orders" o JOIN "checkouts" c ON c.id=o."checkoutId"
   JOIN "order_preparations" p ON p."orderId"=o.id WHERE o.id=NEW."orderId" AND c.status='PAID_ESCROW' AND p.status='READY')
  THEN RAISE EXCEPTION 'Mission acceptance requires paid and ready order'; END IF;
 END IF;
 RETURN NEW;
END; $$;

CREATE OR REPLACE FUNCTION verify_mission_pointer() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE rid text; actual text; expected text;
BEGIN
 IF TG_TABLE_NAME='rider_missions' THEN rid:=NEW."riderId"; ELSE rid:=NEW."userId"; END IF;
 SELECT id INTO expected FROM "rider_missions" WHERE "riderId"=rid AND status IN ('ASSIGNED','ACCEPTED','EN_ROUTE_PICKUP','AT_PICKUP','PICKUP_ACKNOWLEDGED','COLLECTED','IN_TRANSIT','AWAITING_OTP');
 SELECT "currentMissionId" INTO actual FROM "rider_operations" WHERE "userId"=rid;
 IF actual IS DISTINCT FROM expected THEN RAISE EXCEPTION 'Mission occupation mismatch'; END IF;
 RETURN NULL;
END; $$;

CREATE OR REPLACE FUNCTION verify_mission_event() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE m record; action_value text;
BEGIN
 IF TG_TABLE_NAME='rider_missions' THEN SELECT * INTO m FROM "rider_missions" WHERE id=NEW.id;
 ELSE SELECT * INTO m FROM "rider_missions" WHERE id=NEW."missionId"; END IF;
 SELECT action INTO action_value FROM "mission_events" WHERE "missionId"=m.id AND revision=m.revision;
 IF action_value IS DISTINCT FROM (CASE m.status WHEN 'ASSIGNED' THEN 'ASSIGN' WHEN 'ACCEPTED' THEN 'ACCEPT' WHEN 'REJECTED' THEN 'REJECT' WHEN 'EN_ROUTE_PICKUP' THEN 'START_PICKUP' WHEN 'AT_PICKUP' THEN 'ARRIVE_PICKUP' WHEN 'PICKUP_ACKNOWLEDGED' THEN 'ACK_PICKUP' WHEN 'COLLECTED' THEN 'CONFIRM_HANDOVER' WHEN 'IN_TRANSIT' THEN 'START_DELIVERY' WHEN 'AWAITING_OTP' THEN 'ARRIVE_DELIVERY' ELSE 'REVOKE' END) THEN RAISE EXCEPTION 'Mission event mismatch'; END IF;
 RETURN NULL;
END; $$;

CREATE OR REPLACE FUNCTION prevent_preparation_during_mission() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM "rider_missions" WHERE "orderId"=NEW."orderId" AND status IN ('ASSIGNED','ACCEPTED','EN_ROUTE_PICKUP','AT_PICKUP','PICKUP_ACKNOWLEDGED','COLLECTED','IN_TRANSIT','AWAITING_OTP'))
 THEN RAISE EXCEPTION 'Revoke the active mission before changing preparation'; END IF;
 RETURN NEW;
END; $$;

-- Each event must match the current revision at insertion; no fabricated event actor.
CREATE FUNCTION mission_event_actor_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE m record; expected_action text; farmer_id text;
BEGIN
 SELECT * INTO m FROM rider_missions WHERE id=NEW."missionId";
 expected_action:=CASE m.status WHEN 'ASSIGNED' THEN 'ASSIGN' WHEN 'ACCEPTED' THEN 'ACCEPT' WHEN 'REJECTED' THEN 'REJECT' WHEN 'REVOKED' THEN 'REVOKE' WHEN 'EN_ROUTE_PICKUP' THEN 'START_PICKUP' WHEN 'AT_PICKUP' THEN 'ARRIVE_PICKUP' WHEN 'PICKUP_ACKNOWLEDGED' THEN 'ACK_PICKUP' WHEN 'COLLECTED' THEN 'CONFIRM_HANDOVER' WHEN 'IN_TRANSIT' THEN 'START_DELIVERY' WHEN 'AWAITING_OTP' THEN 'ARRIVE_DELIVERY' END;
 IF NEW.revision<>m.revision OR NEW.action IS DISTINCT FROM expected_action OR NEW.reason IS DISTINCT FROM m.reason THEN RAISE EXCEPTION 'Mission event does not match state'; END IF;
 IF NEW.action='CONFIRM_HANDOVER' THEN
  SELECT "farmerId" INTO farmer_id FROM farmer_orders WHERE id=m."orderId";
  IF NEW."actorId"<>farmer_id THEN RAISE EXCEPTION 'Handover requires farmer'; END IF;
 ELSIF NEW.action NOT IN ('ASSIGN','REVOKE') AND NEW."actorId"<>m."riderId" THEN RAISE EXCEPTION 'Mission event requires assigned rider'; END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER mission_event_actor BEFORE INSERT ON mission_events FOR EACH ROW EXECUTE FUNCTION mission_event_actor_guard();
