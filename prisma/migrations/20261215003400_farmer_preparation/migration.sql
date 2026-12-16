CREATE TABLE "order_preparations" (
 "orderId" TEXT PRIMARY KEY REFERENCES "farmer_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "status" TEXT NOT NULL CHECK ("status" IN ('PREPARING','READY','BLOCKED')),
 "revision" INTEGER NOT NULL CHECK ("revision" BETWEEN 1 AND 2000000000),
 "reason" TEXT, "startedAt" TIMESTAMP(3), "readyAt" TIMESTAMP(3), "updatedAt" TIMESTAMP(3) NOT NULL,
 CHECK (("status"='BLOCKED')=("reason" IS NOT NULL)),
 CHECK (("status"='READY')=("readyAt" IS NOT NULL)),
 CHECK ("status"='BLOCKED' OR "startedAt" IS NOT NULL)
);
CREATE INDEX "order_preparations_status_updatedAt_idx" ON "order_preparations"("status","updatedAt");
CREATE TABLE "preparation_events" (
 "id" TEXT PRIMARY KEY, "orderId" TEXT NOT NULL REFERENCES "farmer_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "requestId" TEXT NOT NULL, "actorId" TEXT NOT NULL,
 "action" TEXT NOT NULL CHECK ("action" IN ('START','READY','REPORT_ISSUE','RESUME')),
 "previousStatus" TEXT NOT NULL CHECK ("previousStatus" IN ('PENDING','PREPARING','READY','BLOCKED')),
 "nextStatus" TEXT NOT NULL CHECK ("nextStatus" IN ('PREPARING','READY','BLOCKED')),
 "revision" INTEGER NOT NULL CHECK ("revision" BETWEEN 1 AND 2000000000), "reason" TEXT,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE ("orderId","requestId"), UNIQUE ("orderId","revision"),
 CHECK ((("action"='START' AND "previousStatus"='PENDING' AND "nextStatus"='PREPARING')
 OR ("action"='READY' AND "previousStatus"='PREPARING' AND "nextStatus"='READY')
 OR ("action"='REPORT_ISSUE' AND "previousStatus" IN ('PENDING','PREPARING','READY') AND "nextStatus"='BLOCKED')
 OR ("action"='RESUME' AND "previousStatus"='BLOCKED' AND "nextStatus"='PREPARING'))),
 CHECK (("action" IN ('REPORT_ISSUE','RESUME'))=("reason" IS NOT NULL)),
 CHECK ("reason" IS NULL OR char_length(btrim("reason")) BETWEEN 5 AND 500)
);
CREATE TRIGGER preparation_events_immutable BEFORE UPDATE OR DELETE ON "preparation_events" FOR EACH ROW EXECUTE FUNCTION immutable_order_snapshot();
-- No payment simulation or paid status is introduced in alpha.29.
-- The future finance migration must establish PAID_ESCROW only from verified funds.
CREATE FUNCTION preparation_paid_gate() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Preparation history cannot be deleted'; END IF;
 IF NOT EXISTS (SELECT 1 FROM "farmer_orders" o JOIN "checkouts" c ON c."id"=o."checkoutId" WHERE o."id"=NEW."orderId" AND c."status"='PAID_ESCROW')
 THEN RAISE EXCEPTION 'Preparation requires confirmed escrow'; END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER preparation_requires_payment BEFORE INSERT OR UPDATE OR DELETE ON "order_preparations" FOR EACH ROW EXECUTE FUNCTION preparation_paid_gate();
CREATE TRIGGER preparation_event_requires_payment BEFORE INSERT ON "preparation_events" FOR EACH ROW EXECUTE FUNCTION preparation_paid_gate();
CREATE FUNCTION preparation_transition() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='INSERT' THEN
  IF NEW."revision"<>1 OR NEW."status" NOT IN ('PREPARING','BLOCKED') THEN RAISE EXCEPTION 'Invalid initial preparation'; END IF;
 ELSE
  IF NEW."orderId"<>OLD."orderId" OR NEW."revision"<>OLD."revision"+1 OR NOT (
   (OLD."status"='PREPARING' AND NEW."status" IN ('READY','BLOCKED')) OR
   (OLD."status"='READY' AND NEW."status"='BLOCKED') OR
   (OLD."status"='BLOCKED' AND NEW."status"='PREPARING'))
  THEN RAISE EXCEPTION 'Invalid preparation transition'; END IF;
 END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER preparation_transition_guard BEFORE INSERT OR UPDATE ON "order_preparations" FOR EACH ROW EXECUTE FUNCTION preparation_transition();
CREATE FUNCTION preparation_event_consistency() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE current_revision integer; current_status text; last_status text;
BEGIN
 SELECT "revision","status" INTO current_revision,current_status FROM "order_preparations" WHERE "orderId"=NEW."orderId";
 SELECT "nextStatus" INTO last_status FROM "preparation_events" WHERE "orderId"=NEW."orderId" AND "revision"=current_revision;
 IF current_revision IS NULL OR last_status IS DISTINCT FROM current_status THEN RAISE EXCEPTION 'Preparation event missing or inconsistent'; END IF;
 RETURN NULL;
END; $$;
CREATE CONSTRAINT TRIGGER preparation_state_event AFTER INSERT OR UPDATE ON "order_preparations" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION preparation_event_consistency();
CREATE CONSTRAINT TRIGGER preparation_event_state AFTER INSERT ON "preparation_events" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION preparation_event_consistency();

CREATE FUNCTION preparation_event_matches_transition() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE state_row record; prior_status text;
BEGIN
 SELECT "revision","status","reason" INTO state_row FROM "order_preparations" WHERE "orderId"=NEW."orderId";
 IF NOT FOUND OR state_row."revision"<>NEW."revision" OR state_row."status"<>NEW."nextStatus"
 OR (NEW."action"='REPORT_ISSUE' AND state_row."reason" IS DISTINCT FROM NEW."reason")
 THEN RAISE EXCEPTION 'Event does not match preparation transition'; END IF;
 IF NEW."revision"=1 THEN prior_status:='PENDING';
 ELSE SELECT "nextStatus" INTO prior_status FROM "preparation_events" WHERE "orderId"=NEW."orderId" AND "revision"=NEW."revision"-1; END IF;
 IF prior_status IS DISTINCT FROM NEW."previousStatus" THEN RAISE EXCEPTION 'Preparation event chain mismatch'; END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER preparation_event_chain BEFORE INSERT ON "preparation_events" FOR EACH ROW EXECUTE FUNCTION preparation_event_matches_transition();
