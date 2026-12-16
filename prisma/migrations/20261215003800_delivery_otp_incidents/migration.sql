CREATE TABLE delivery_otp_issues (
 id TEXT PRIMARY KEY,"missionId" TEXT NOT NULL REFERENCES rider_missions(id) ON DELETE RESTRICT ON UPDATE CASCADE,
 "actorId" TEXT NOT NULL,"requestId" TEXT NOT NULL,state TEXT NOT NULL CHECK(state IN ('SENDING','SENT','FAILED','INVALIDATED','USED','LOCKED')),
 "otpHash" TEXT,"expiresAt" TIMESTAMP(3) NOT NULL,"createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,"sentAt" TIMESTAMP(3),
 UNIQUE("actorId","requestId"), CHECK ((state IN ('SENDING','SENT'))=("otpHash" IS NOT NULL)), CHECK(state<>'SENT' OR "sentAt" IS NOT NULL)
);
CREATE UNIQUE INDEX delivery_otp_one_live ON delivery_otp_issues("missionId") WHERE state IN ('SENDING','SENT');
CREATE INDEX "delivery_otp_issues_missionId_createdAt_idx" ON delivery_otp_issues("missionId","createdAt");
CREATE TABLE delivery_otp_attempts (
 id TEXT PRIMARY KEY,"missionId" TEXT NOT NULL REFERENCES rider_missions(id) ON DELETE RESTRICT ON UPDATE CASCADE,
 "issueId" TEXT NOT NULL REFERENCES delivery_otp_issues(id) ON DELETE RESTRICT ON UPDATE CASCADE,
 "actorId" TEXT NOT NULL,"requestId" TEXT NOT NULL,outcome TEXT NOT NULL CHECK(outcome IN ('WRONG','SUCCESS')),
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE("actorId","requestId")
);
CREATE UNIQUE INDEX delivery_otp_one_success ON delivery_otp_attempts("missionId") WHERE outcome='SUCCESS';
CREATE INDEX "delivery_otp_attempts_missionId_createdAt_idx" ON delivery_otp_attempts("missionId","createdAt");
CREATE TABLE delivery_proofs (
 "missionId" TEXT PRIMARY KEY REFERENCES rider_missions(id) ON DELETE RESTRICT ON UPDATE CASCADE,
 "attemptId" TEXT NOT NULL UNIQUE REFERENCES delivery_otp_attempts(id) ON DELETE RESTRICT ON UPDATE CASCADE,
 "verifiedBy" TEXT NOT NULL,"verifiedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE mission_incidents (
 id TEXT PRIMARY KEY,"missionId" TEXT NOT NULL REFERENCES rider_missions(id) ON DELETE RESTRICT ON UPDATE CASCADE,
 "actorId" TEXT NOT NULL,"requestId" TEXT NOT NULL,kind TEXT NOT NULL CHECK(kind IN ('OTP_LOCKED','GPS','GOODS','RECIPIENT_UNAVAILABLE','OTHER')),
 reason TEXT NOT NULL CHECK(char_length(btrim(reason)) BETWEEN 5 AND 500),
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,"resolvedAt" TIMESTAMP(3),"resolvedBy" TEXT,resolution TEXT,
 UNIQUE("actorId","requestId"),
 CHECK (("resolvedAt" IS NULL AND "resolvedBy" IS NULL AND resolution IS NULL) OR ("resolvedAt" IS NOT NULL AND "resolvedBy" IS NOT NULL AND resolution IS NOT NULL AND char_length(btrim(resolution)) BETWEEN 5 AND 500)),
 CHECK (kind<>'OTP_LOCKED' OR "resolvedAt" IS NULL)
);
CREATE UNIQUE INDEX mission_one_open_incident ON mission_incidents("missionId") WHERE "resolvedAt" IS NULL;
CREATE INDEX "mission_incidents_missionId_createdAt_idx" ON mission_incidents("missionId","createdAt");
CREATE INDEX "mission_incidents_resolvedAt_createdAt_idx" ON mission_incidents("resolvedAt","createdAt");
CREATE TRIGGER delivery_attempt_immutable BEFORE UPDATE OR DELETE ON delivery_otp_attempts FOR EACH ROW EXECUTE FUNCTION immutable_order_snapshot();
CREATE TRIGGER delivery_proof_immutable BEFORE UPDATE OR DELETE ON delivery_proofs FOR EACH ROW EXECUTE FUNCTION immutable_order_snapshot();
CREATE FUNCTION incident_close_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Incident history immutable'; END IF;
 IF OLD."resolvedAt" IS NOT NULL OR NEW."resolvedAt" IS NULL OR (to_jsonb(OLD)-'resolvedAt'-'resolvedBy'-'resolution') IS DISTINCT FROM (to_jsonb(NEW)-'resolvedAt'-'resolvedBy'-'resolution') THEN RAISE EXCEPTION 'Invalid incident transition'; END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER incident_close_guard BEFORE UPDATE OR DELETE ON mission_incidents FOR EACH ROW EXECUTE FUNCTION incident_close_only();
ALTER TABLE rider_missions DROP CONSTRAINT mission_status_valid, DROP CONSTRAINT mission_closed_valid;
ALTER TABLE rider_missions ADD CONSTRAINT mission_status_valid CHECK(status IN ('ASSIGNED','ACCEPTED','EN_ROUTE_PICKUP','AT_PICKUP','PICKUP_ACKNOWLEDGED','COLLECTED','IN_TRANSIT','AWAITING_OTP','REJECTED','REVOKED','DELIVERED')),
 ADD CONSTRAINT mission_closed_valid CHECK((status IN ('REJECTED','REVOKED','DELIVERED'))=("closedAt" IS NOT NULL));
ALTER TABLE mission_events DROP CONSTRAINT mission_action_valid;
ALTER TABLE mission_events ADD CONSTRAINT mission_action_valid CHECK(action IN ('ASSIGN','ACCEPT','REJECT','REVOKE','START_PICKUP','ARRIVE_PICKUP','ACK_PICKUP','CONFIRM_HANDOVER','START_DELIVERY','ARRIVE_DELIVERY','CONFIRM_DELIVERY'));
DROP INDEX rider_mission_one_order;
CREATE UNIQUE INDEX rider_mission_one_order ON rider_missions("orderId") WHERE status NOT IN ('REJECTED','REVOKED');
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
   (OLD.status='IN_TRANSIT' AND NEW.status='AWAITING_OTP') OR
   (OLD.status='AWAITING_OTP' AND NEW.status='DELIVERED'))
   OR (to_jsonb(OLD)-'status'-'revision'-'acceptedAt'-'closedAt'-'reason') IS DISTINCT FROM (to_jsonb(NEW)-'status'-'revision'-'acceptedAt'-'closedAt'-'reason')
   OR (NEW.status<>'ACCEPTED' AND NEW."acceptedAt" IS DISTINCT FROM OLD."acceptedAt")
  THEN RAISE EXCEPTION 'Invalid mission transition'; END IF;
  IF EXISTS(SELECT 1 FROM mission_incidents WHERE "missionId"=NEW.id AND "resolvedAt" IS NULL) THEN RAISE EXCEPTION 'Mission incident unresolved'; END IF;
  IF NEW.status='DELIVERED' AND NOT EXISTS(SELECT 1 FROM delivery_proofs WHERE "missionId"=NEW.id) THEN RAISE EXCEPTION 'Delivery proof required'; END IF;
  IF NEW.status IN ('DELIVERED','ACCEPTED','EN_ROUTE_PICKUP','AT_PICKUP','PICKUP_ACKNOWLEDGED','COLLECTED','IN_TRANSIT','AWAITING_OTP') AND NOT EXISTS(
   SELECT 1 FROM "farmer_orders" o JOIN "checkouts" c ON c.id=o."checkoutId"
   JOIN "order_preparations" p ON p."orderId"=o.id WHERE o.id=NEW."orderId" AND c.status='PAID_ESCROW' AND p.status='READY')
  THEN RAISE EXCEPTION 'Mission acceptance requires paid and ready order'; END IF;
 END IF;
 RETURN NEW;
END; $$;


CREATE OR REPLACE FUNCTION verify_mission_event() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE m record; action_value text;
BEGIN
 IF TG_TABLE_NAME='rider_missions' THEN SELECT * INTO m FROM "rider_missions" WHERE id=NEW.id;
 ELSE SELECT * INTO m FROM "rider_missions" WHERE id=NEW."missionId"; END IF;
 SELECT action INTO action_value FROM "mission_events" WHERE "missionId"=m.id AND revision=m.revision;
 IF action_value IS DISTINCT FROM (CASE m.status WHEN 'ASSIGNED' THEN 'ASSIGN' WHEN 'ACCEPTED' THEN 'ACCEPT' WHEN 'REJECTED' THEN 'REJECT' WHEN 'EN_ROUTE_PICKUP' THEN 'START_PICKUP' WHEN 'AT_PICKUP' THEN 'ARRIVE_PICKUP' WHEN 'PICKUP_ACKNOWLEDGED' THEN 'ACK_PICKUP' WHEN 'COLLECTED' THEN 'CONFIRM_HANDOVER' WHEN 'IN_TRANSIT' THEN 'START_DELIVERY' WHEN 'DELIVERED' THEN 'CONFIRM_DELIVERY' WHEN 'AWAITING_OTP' THEN 'ARRIVE_DELIVERY' ELSE 'REVOKE' END) THEN RAISE EXCEPTION 'Mission event mismatch'; END IF;
 RETURN NULL;
END; $$;


CREATE OR REPLACE FUNCTION prevent_preparation_during_mission() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM "rider_missions" WHERE "orderId"=NEW."orderId" AND status IN ('ASSIGNED','ACCEPTED','EN_ROUTE_PICKUP','AT_PICKUP','PICKUP_ACKNOWLEDGED','COLLECTED','IN_TRANSIT','AWAITING_OTP','DELIVERED'))
 THEN RAISE EXCEPTION 'Revoke the active mission before changing preparation'; END IF;
 RETURN NEW;
END; $$;


CREATE OR REPLACE FUNCTION mission_event_actor_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE m record; expected_action text; farmer_id text;
BEGIN
 SELECT * INTO m FROM rider_missions WHERE id=NEW."missionId";
 expected_action:=CASE m.status WHEN 'ASSIGNED' THEN 'ASSIGN' WHEN 'ACCEPTED' THEN 'ACCEPT' WHEN 'REJECTED' THEN 'REJECT' WHEN 'REVOKED' THEN 'REVOKE' WHEN 'EN_ROUTE_PICKUP' THEN 'START_PICKUP' WHEN 'AT_PICKUP' THEN 'ARRIVE_PICKUP' WHEN 'PICKUP_ACKNOWLEDGED' THEN 'ACK_PICKUP' WHEN 'COLLECTED' THEN 'CONFIRM_HANDOVER' WHEN 'IN_TRANSIT' THEN 'START_DELIVERY' WHEN 'DELIVERED' THEN 'CONFIRM_DELIVERY' WHEN 'AWAITING_OTP' THEN 'ARRIVE_DELIVERY' END;
 IF NEW.revision<>m.revision OR NEW.action IS DISTINCT FROM expected_action OR NEW.reason IS DISTINCT FROM m.reason THEN RAISE EXCEPTION 'Mission event does not match state'; END IF;
 IF NEW.action='CONFIRM_HANDOVER' THEN
  SELECT "farmerId" INTO farmer_id FROM farmer_orders WHERE id=m."orderId";
  IF NEW."actorId"<>farmer_id THEN RAISE EXCEPTION 'Handover requires farmer'; END IF;
 ELSIF NEW.action NOT IN ('ASSIGN','REVOKE') AND NEW."actorId"<>m."riderId" THEN RAISE EXCEPTION 'Mission event requires assigned rider'; END IF;
 RETURN NEW;
END; $$;

CREATE FUNCTION delivery_proof_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM rider_missions m JOIN delivery_otp_attempts a ON a."missionId"=m.id JOIN delivery_otp_issues i ON i.id=a."issueId" AND i."missionId"=m.id JOIN farmer_orders o ON o.id=m."orderId" JOIN checkouts c ON c.id=o."checkoutId"
 WHERE m.id=NEW."missionId" AND m.status='AWAITING_OTP' AND c.status='PAID_ESCROW' AND a.id=NEW."attemptId" AND a.outcome='SUCCESS' AND a."actorId"=m."riderId" AND NEW."verifiedBy"=m."riderId" AND i.state='USED')
 OR EXISTS(SELECT 1 FROM mission_incidents WHERE "missionId"=NEW."missionId" AND "resolvedAt" IS NULL) THEN RAISE EXCEPTION 'Invalid delivery proof'; END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER delivery_proof_valid BEFORE INSERT ON delivery_proofs FOR EACH ROW EXECUTE FUNCTION delivery_proof_guard();
CREATE FUNCTION delivery_proof_final() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM rider_missions WHERE id=NEW."missionId" AND status='DELIVERED') THEN RAISE EXCEPTION 'Proof requires delivered mission'; END IF;
 RETURN NULL;
END; $$;
CREATE CONSTRAINT TRIGGER delivery_proof_consistency AFTER INSERT ON delivery_proofs DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION delivery_proof_final();

CREATE FUNCTION delivery_otp_issue_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'OTP issue history immutable'; END IF;
 IF TG_OP='INSERT' THEN
  IF NEW.state<>'SENDING' OR NEW."sentAt" IS NOT NULL OR NEW."otpHash" !~ '^[0-9a-f]{64}$' OR NEW."expiresAt"<=CURRENT_TIMESTAMP
  OR NOT EXISTS(SELECT 1 FROM rider_missions m JOIN farmer_orders o ON o.id=m."orderId" JOIN checkouts c ON c.id=o."checkoutId"
    WHERE m.id=NEW."missionId" AND m.status='AWAITING_OTP' AND c.status='PAID_ESCROW' AND NEW."actorId" IN (m."riderId",c."customerId"))
  OR EXISTS(SELECT 1 FROM mission_incidents WHERE "missionId"=NEW."missionId" AND "resolvedAt" IS NULL)
  OR (SELECT count(*) FROM delivery_otp_issues WHERE "missionId"=NEW."missionId")>=3
  OR (SELECT count(*) FROM delivery_otp_attempts WHERE "missionId"=NEW."missionId" AND outcome='WRONG')>=5
  THEN RAISE EXCEPTION 'Invalid OTP issuance'; END IF;
 ELSE
  IF (to_jsonb(OLD)-'state'-'otpHash'-'sentAt') IS DISTINCT FROM (to_jsonb(NEW)-'state'-'otpHash'-'sentAt')
   OR NOT ((OLD.state='SENDING' AND NEW.state IN ('SENT','FAILED','INVALIDATED')) OR (OLD.state='SENT' AND NEW.state IN ('USED','LOCKED','INVALIDATED')))
   OR (NEW.state='SENT' AND NEW."otpHash" IS DISTINCT FROM OLD."otpHash")
   OR (NEW.state<>'SENT' AND NEW."sentAt" IS DISTINCT FROM OLD."sentAt")
  THEN RAISE EXCEPTION 'Invalid OTP issue transition'; END IF;
 END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER delivery_otp_issue_valid BEFORE INSERT OR UPDATE OR DELETE ON delivery_otp_issues FOR EACH ROW EXECUTE FUNCTION delivery_otp_issue_guard();
CREATE FUNCTION delivery_otp_attempt_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM rider_missions m JOIN delivery_otp_issues i ON i."missionId"=m.id JOIN farmer_orders o ON o.id=m."orderId" JOIN checkouts c ON c.id=o."checkoutId"
  WHERE m.id=NEW."missionId" AND m.status='AWAITING_OTP' AND c.status='PAID_ESCROW' AND i.id=NEW."issueId" AND i.state='SENT' AND i."expiresAt">CURRENT_TIMESTAMP AND m."riderId"=NEW."actorId")
 OR EXISTS(SELECT 1 FROM mission_incidents WHERE "missionId"=NEW."missionId" AND "resolvedAt" IS NULL)
 OR (SELECT count(*) FROM delivery_otp_attempts WHERE "missionId"=NEW."missionId" AND outcome='WRONG')>=5
 THEN RAISE EXCEPTION 'Invalid OTP attempt'; END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER delivery_otp_attempt_valid BEFORE INSERT ON delivery_otp_attempts FOR EACH ROW EXECUTE FUNCTION delivery_otp_attempt_guard();
CREATE FUNCTION delivery_otp_attempt_final() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.outcome='SUCCESS' AND NOT EXISTS(SELECT 1 FROM delivery_proofs WHERE "attemptId"=NEW.id) THEN RAISE EXCEPTION 'Successful attempt requires delivery proof'; END IF;
 IF (SELECT count(*) FROM delivery_otp_attempts WHERE "missionId"=NEW."missionId" AND outcome='WRONG')>=5
 AND NOT EXISTS(SELECT 1 FROM mission_incidents WHERE "missionId"=NEW."missionId" AND kind='OTP_LOCKED' AND "resolvedAt" IS NULL)
 THEN RAISE EXCEPTION 'OTP budget exhausted without lock'; END IF;
 RETURN NULL;
END; $$;
CREATE CONSTRAINT TRIGGER delivery_otp_attempt_consistency AFTER INSERT ON delivery_otp_attempts DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION delivery_otp_attempt_final();
