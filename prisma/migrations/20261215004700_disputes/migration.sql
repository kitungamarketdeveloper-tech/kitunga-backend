CREATE TABLE dispute_cases(id TEXT PRIMARY KEY,"orderId" TEXT NOT NULL REFERENCES farmer_orders(id),"openedBy" TEXT NOT NULL REFERENCES users(id),reason TEXT NOT NULL CHECK(char_length(btrim(reason)) BETWEEN 10 AND 2000),status TEXT NOT NULL DEFAULT 'OPEN' CHECK(status IN ('OPEN','CLOSED')),"createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,"closedAt" TIMESTAMP(3),CHECK((status='CLOSED')=("closedAt" IS NOT NULL)));
CREATE UNIQUE INDEX dispute_one_open ON dispute_cases("orderId") WHERE status='OPEN';
CREATE INDEX dispute_cases_orderId_createdAt_idx ON dispute_cases("orderId","createdAt");
CREATE TABLE dispute_messages(id TEXT PRIMARY KEY,"caseId" TEXT NOT NULL REFERENCES dispute_cases(id),"actorId" TEXT NOT NULL REFERENCES users(id),body TEXT NOT NULL CHECK(char_length(btrim(body)) BETWEEN 1 AND 4000),"createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE INDEX dispute_messages_caseId_createdAt_idx ON dispute_messages("caseId","createdAt");
CREATE TABLE dispute_decisions("caseId" TEXT PRIMARY KEY REFERENCES dispute_cases(id),action TEXT NOT NULL CHECK(action IN ('DISMISS','RELEASE_VERIFIED','REFUND_REVIEW')),reason TEXT NOT NULL CHECK(char_length(btrim(reason)) BETWEEN 10 AND 2000),"proposedBy" TEXT NOT NULL REFERENCES users(id),"approvedBy" TEXT REFERENCES users(id),"approvedAt" TIMESTAMP(3),"createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,CHECK(("approvedBy" IS NULL)=("approvedAt" IS NULL)),CHECK("approvedBy"<>"proposedBy"));
CREATE TRIGGER dispute_messages_immutable BEFORE UPDATE OR DELETE ON dispute_messages FOR EACH ROW EXECUTE FUNCTION immutable_order_snapshot();
CREATE FUNCTION dispute_release_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.state='RELEASED' AND OLD.state IS DISTINCT FROM NEW.state AND EXISTS(SELECT 1 FROM dispute_cases WHERE "orderId"=NEW."orderId" AND status='OPEN') THEN RAISE EXCEPTION 'Open dispute blocks escrow release'; END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER dispute_release_guard BEFORE UPDATE ON order_escrows FOR EACH ROW EXECUTE FUNCTION dispute_release_guard();
CREATE FUNCTION dispute_case_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Immutable dispute'; END IF;
 IF OLD.status<>'OPEN' OR NEW.status<>'CLOSED' OR (to_jsonb(OLD)-'status'-'closedAt')<>(to_jsonb(NEW)-'status'-'closedAt') OR NOT EXISTS(SELECT 1 FROM dispute_decisions WHERE "caseId"=OLD.id AND "approvedAt" IS NOT NULL AND action<>'REFUND_REVIEW') THEN RAISE EXCEPTION 'Invalid dispute closure'; END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER dispute_case_guard BEFORE UPDATE OR DELETE ON dispute_cases FOR EACH ROW EXECUTE FUNCTION dispute_case_guard();
CREATE FUNCTION dispute_decision_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Immutable decision'; END IF;
 IF OLD."approvedAt" IS NOT NULL OR NEW."approvedAt" IS NULL OR (to_jsonb(OLD)-'approvedAt'-'approvedBy')<>(to_jsonb(NEW)-'approvedAt'-'approvedBy') THEN RAISE EXCEPTION 'Invalid decision approval'; END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER dispute_decision_guard BEFORE UPDATE OR DELETE ON dispute_decisions FOR EACH ROW EXECUTE FUNCTION dispute_decision_guard();
