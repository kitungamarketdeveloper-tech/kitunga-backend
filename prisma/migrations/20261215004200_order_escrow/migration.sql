DO $$ DECLARE c record; BEGIN
 FOR c IN SELECT conname FROM pg_constraint WHERE conrelid='ledger_journals'::regclass AND contype='c' AND position('PAYMENT_CAPTURE' in pg_get_constraintdef(oid))>0
 LOOP EXECUTE format('ALTER TABLE ledger_journals DROP CONSTRAINT %I',c.conname); END LOOP;
END $$;
ALTER TABLE ledger_journals ADD CONSTRAINT ledger_source_valid CHECK("sourceType" IN ('PAYMENT_CAPTURE','ESCROW_ALLOCATE','ESCROW_RELEASE','REFUND','FARMER_PAYOUT_RESERVE','FARMER_PAYOUT_SETTLE','FARMER_PAYOUT_RESTORE','RIDER_ACCRUAL','RIDER_SETTLEMENT','PSP_SETTLEMENT','PSP_FEE','DISPUTE_HOLD','DISPUTE_RELEASE','REVERSAL'));
CREATE TABLE order_escrows (
 "orderId" TEXT PRIMARY KEY REFERENCES farmer_orders(id) ON DELETE RESTRICT ON UPDATE CASCADE,
 "paymentId" TEXT NOT NULL REFERENCES payment_intents(id) ON DELETE RESTRICT ON UPDATE CASCADE,
 currency TEXT NOT NULL CHECK(currency IN ('USD','CDF')),gross BIGINT NOT NULL CHECK(gross BETWEEN 1 AND 9000000000000000),
 commission BIGINT NOT NULL CHECK(commission BETWEEN 0 AND gross),net BIGINT NOT NULL CHECK(net=gross-commission),
 "deliveryFee" BIGINT NOT NULL CHECK("deliveryFee" BETWEEN 0 AND 9000000000000000),
 state TEXT NOT NULL DEFAULT 'HELD' CHECK(state IN ('HELD','RELEASED','DISPUTED')),
 "allocationJournalId" TEXT UNIQUE REFERENCES ledger_journals(id) ON DELETE RESTRICT ON UPDATE CASCADE,
 "releaseJournalId" TEXT UNIQUE REFERENCES ledger_journals(id) ON DELETE RESTRICT ON UPDATE CASCADE,
 "disputeJournalId" TEXT UNIQUE REFERENCES ledger_journals(id) ON DELETE RESTRICT ON UPDATE CASCADE,
 "missionId" TEXT UNIQUE REFERENCES rider_missions(id) ON DELETE RESTRICT ON UPDATE CASCADE,
 "allocatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,"settledAt" TIMESTAMP(3),
 CHECK ((net>0)=("allocationJournalId" IS NOT NULL)),
 CHECK ((state='RELEASED')=("releaseJournalId" IS NOT NULL)),
 CHECK (("disputeJournalId" IS NOT NULL)=(state='DISPUTED' AND net>0)),
 CHECK ((state='HELD')=("missionId" IS NULL)), CHECK ((state='HELD')=("settledAt" IS NULL))
);
CREATE INDEX "order_escrows_paymentId_state_idx" ON order_escrows("paymentId",state);
-- Compare exact expected accounting lines, excluding zero amounts.
CREATE FUNCTION escrow_exact_journal(jid text,src text,oid text,cur text,expected jsonb) RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE actual jsonb; wanted jsonb;
BEGIN
 SELECT COALESCE(jsonb_agg(v),'[]'::jsonb) INTO wanted FROM jsonb_array_elements(expected) v WHERE v->>3<>'0';
 IF jsonb_array_length(wanted)=0 THEN RETURN jid IS NULL; END IF;
 IF jid IS NULL OR NOT EXISTS(SELECT 1 FROM ledger_journals WHERE id=jid AND state='POSTED' AND "sourceType"=src AND "sourceId"=oid AND currency=cur) THEN RETURN false; END IF;
 SELECT COALESCE(jsonb_agg(jsonb_build_array(a.kind,a."scopeKey",e.side,e.amount::text)),'[]'::jsonb) INTO actual
 FROM ledger_entries e JOIN ledger_accounts a ON a.id=e."accountId" WHERE e."journalId"=jid AND a.currency=cur;
 RETURN jsonb_array_length(actual)=jsonb_array_length(wanted) AND actual @> wanted AND wanted @> actual;
END; $$;
CREATE FUNCTION order_escrow_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE o record; m record;
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Escrow history immutable'; END IF;
 SELECT f."farmerId",f."checkoutId",c.status,c.currency,c."totalAmount",s.gross,s.net,s.commission,p.state AS payment_state,p.amount AS payment_amount,
  (SELECT l->>'fee' FROM jsonb_array_elements(d.legs) l WHERE l->>'orderId'=f.id) AS fee
 INTO o FROM farmer_orders f JOIN checkouts c ON c.id=f."checkoutId" JOIN order_commissions s ON s."orderId"=f.id
 JOIN delivery_quotes d ON d."checkoutId"=c.id JOIN payment_intents p ON p."checkoutId"=c.id AND p.id=NEW."paymentId" WHERE f.id=NEW."orderId";
 IF NOT FOUND OR o.payment_state<>'CAPTURED' OR o.payment_amount<>o."totalAmount" OR o.currency<>NEW.currency OR o.gross<>NEW.gross OR o.net<>NEW.net OR o.commission<>NEW.commission OR o.fee IS DISTINCT FROM NEW."deliveryFee"::text THEN RAISE EXCEPTION 'Escrow snapshot mismatch'; END IF;
 IF TG_OP='INSERT' THEN
  IF o.status<>'PAYMENT_CAPTURED' OR NEW.state<>'HELD' OR NOT escrow_exact_journal(NEW."allocationJournalId",'ESCROW_ALLOCATE',NEW."orderId",NEW.currency,jsonb_build_array(
   jsonb_build_array('CUSTOMER_ESCROW',o."checkoutId",'DEBIT',NEW.net::text),jsonb_build_array('FARMER_ESCROW',o."farmerId",'CREDIT',NEW.net::text)))
  THEN RAISE EXCEPTION 'Invalid escrow allocation'; END IF;
 ELSE
  IF o.status<>'PAID_ESCROW' OR OLD.state<>'HELD' OR NEW.state NOT IN ('RELEASED','DISPUTED') OR
   (to_jsonb(OLD)-'state'-'missionId'-'settledAt'-'releaseJournalId'-'disputeJournalId') IS DISTINCT FROM (to_jsonb(NEW)-'state'-'missionId'-'settledAt'-'releaseJournalId'-'disputeJournalId')
  THEN RAISE EXCEPTION 'Invalid escrow transition'; END IF;
  SELECT * INTO m FROM rider_missions WHERE id=NEW."missionId" AND "orderId"=NEW."orderId";
  IF NOT FOUND THEN RAISE EXCEPTION 'Mission does not belong to escrow'; END IF;
  IF NEW.state='RELEASED' THEN
   IF m.status<>'DELIVERED' OR NOT EXISTS(SELECT 1 FROM delivery_proofs WHERE "missionId"=m.id)
    OR EXISTS(SELECT 1 FROM mission_incidents WHERE "missionId"=m.id AND "resolvedAt" IS NULL)
    OR NOT escrow_exact_journal(NEW."releaseJournalId",'ESCROW_RELEASE',NEW."orderId",NEW.currency,jsonb_build_array(
     jsonb_build_array('FARMER_ESCROW',o."farmerId",'DEBIT',NEW.net::text),
     jsonb_build_array('CUSTOMER_ESCROW',o."checkoutId",'DEBIT',(NEW.commission+NEW."deliveryFee")::text),
     jsonb_build_array('FARMER_AVAILABLE',o."farmerId",'CREDIT',NEW.net::text),
     jsonb_build_array('PLATFORM_COMMISSION_REVENUE','PLATFORM','CREDIT',NEW.commission::text),
     jsonb_build_array('DELIVERY_REVENUE','PLATFORM','CREDIT',NEW."deliveryFee"::text)))
    THEN RAISE EXCEPTION 'Release requires verified delivery and exact journal'; END IF;
  ELSE
   IF m.status<>'AWAITING_OTP' OR NOT EXISTS(SELECT 1 FROM mission_incidents WHERE "missionId"=m.id AND kind='OTP_LOCKED' AND "resolvedAt" IS NULL)
    OR NOT escrow_exact_journal(NEW."disputeJournalId",'DISPUTE_HOLD',NEW."orderId",NEW.currency,jsonb_build_array(
     jsonb_build_array('FARMER_ESCROW',o."farmerId",'DEBIT',NEW.net::text),jsonb_build_array('FARMER_DISPUTED',o."farmerId",'CREDIT',NEW.net::text)))
    THEN RAISE EXCEPTION 'Dispute requires OTP lock and exact journal'; END IF;
  END IF;
 END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER order_escrow_protection BEFORE INSERT OR UPDATE OR DELETE ON order_escrows FOR EACH ROW EXECUTE FUNCTION order_escrow_guard();
ALTER TABLE checkouts DROP CONSTRAINT checkout_delivery_status, DROP CONSTRAINT checkout_delivery_closed, DROP CONSTRAINT checkout_delivery_amounts;
ALTER TABLE checkouts ADD CONSTRAINT checkout_delivery_status CHECK(status IN ('AWAITING_DELIVERY_QUOTE','DELIVERY_QUOTED','PAYMENT_CAPTURED','PAID_ESCROW','COMPLETED','CANCELLED','EXPIRED')),
 ADD CONSTRAINT checkout_delivery_closed CHECK((status IN ('AWAITING_DELIVERY_QUOTE','DELIVERY_QUOTED','PAYMENT_CAPTURED','PAID_ESCROW'))=("closedAt" IS NULL)),
 ADD CONSTRAINT checkout_delivery_amounts CHECK (
 ("deliveryFee" IS NULL AND "totalAmount" IS NULL AND status IN ('AWAITING_DELIVERY_QUOTE','CANCELLED','EXPIRED'))
 OR ("deliveryFee" IS NOT NULL AND "totalAmount" IS NOT NULL AND status<>'AWAITING_DELIVERY_QUOTE'
 AND "deliveryFee" BETWEEN 0 AND 9000000000000000 AND "totalAmount"=subtotal+"deliveryFee" AND "totalAmount"<=9000000000000000));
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
 IF OLD.status='DELIVERY_QUOTED' AND NEW.status='PAYMENT_CAPTURED' AND OLD."expiresAt">CURRENT_TIMESTAMP
 AND (to_jsonb(OLD)-'status')=(to_jsonb(NEW)-'status')
 AND EXISTS(SELECT 1 FROM payment_intents p WHERE p."checkoutId"=NEW.id AND p.state='CAPTURED' AND p.amount=NEW."totalAmount" AND p.currency=NEW.currency)
 AND EXISTS(SELECT 1 FROM checkout_holds h WHERE h."checkoutId"=NEW.id)
 AND NOT EXISTS(SELECT 1 FROM checkout_holds h JOIN stock_reservations r ON r.id=h."reservationId" WHERE h."checkoutId"=NEW.id AND r.status<>'CONSUMED')
 THEN RETURN NEW; END IF;
 IF OLD.status='PAYMENT_CAPTURED' AND NEW.status='PAID_ESCROW'
 AND (to_jsonb(OLD)-'status')=(to_jsonb(NEW)-'status')
 AND EXISTS(SELECT 1 FROM farmer_orders o WHERE o."checkoutId"=NEW.id)
 AND NOT EXISTS(SELECT 1 FROM farmer_orders o LEFT JOIN order_escrows e ON e."orderId"=o.id WHERE o."checkoutId"=NEW.id AND (e."orderId" IS NULL OR e.state<>'HELD'))
 THEN RETURN NEW; END IF;
 IF OLD.status='PAID_ESCROW' AND NEW.status='COMPLETED' AND NEW."closedAt" IS NOT NULL
 AND (to_jsonb(OLD)-'status'-'closedAt')=(to_jsonb(NEW)-'status'-'closedAt')
 AND EXISTS(SELECT 1 FROM farmer_orders o WHERE o."checkoutId"=NEW.id)
 AND NOT EXISTS(SELECT 1 FROM farmer_orders o LEFT JOIN order_escrows e ON e."orderId"=o.id WHERE o."checkoutId"=NEW.id AND (e."orderId" IS NULL OR e.state<>'RELEASED'))
 THEN RETURN NEW; END IF;
 RAISE EXCEPTION 'Invalid checkout transition';
END; $$;



CREATE OR REPLACE FUNCTION payment_capture_consistency() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.state='CAPTURED' AND NOT EXISTS(SELECT 1 FROM checkouts WHERE id=NEW."checkoutId" AND status IN ('PAYMENT_CAPTURED','PAID_ESCROW','COMPLETED')) THEN RAISE EXCEPTION 'Captured payment requires captured checkout'; END IF;
 IF NEW.state IN ('CAPTURED','CAPTURED_REVIEW') AND NOT EXISTS(
  SELECT 1 FROM payment_observations o WHERE o."paymentId"=NEW.id AND o."providerState"='SUCCESS'
  AND o."providerReference"=NEW."providerReference" AND o."observedCurrency"=NEW.currency AND o."observedAmount"=NEW.amount AND o.disposition=NEW.state
 ) THEN RAISE EXCEPTION 'Capture requires matching verification observation'; END IF;
 RETURN NULL;
END; $$;

CREATE FUNCTION escrow_allocation_final() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE cid text;
BEGIN
 SELECT "checkoutId" INTO cid FROM farmer_orders WHERE id=NEW."orderId";
 IF NOT EXISTS(SELECT 1 FROM checkouts WHERE id=cid AND status IN ('PAID_ESCROW','COMPLETED'))
 OR EXISTS(SELECT 1 FROM farmer_orders o LEFT JOIN order_escrows e ON e."orderId"=o.id WHERE o."checkoutId"=cid AND e."orderId" IS NULL)
 OR (SELECT sum(e.gross+e."deliveryFee") FROM order_escrows e JOIN farmer_orders o ON o.id=e."orderId" WHERE o."checkoutId"=cid) IS DISTINCT FROM (SELECT "totalAmount"::numeric FROM checkouts WHERE id=cid)
 THEN RAISE EXCEPTION 'Escrow allocation must cover checkout exactly'; END IF;
 RETURN NULL;
END; $$;
CREATE CONSTRAINT TRIGGER escrow_allocation_consistency AFTER INSERT ON order_escrows DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION escrow_allocation_final();
CREATE FUNCTION escrow_proof_final() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM order_escrows e JOIN rider_missions m ON m."orderId"=e."orderId" WHERE m.id=NEW."missionId" AND e."missionId"=m.id AND e.state='RELEASED') THEN RAISE EXCEPTION 'Delivery proof requires escrow release'; END IF;
 RETURN NULL;
END; $$;
CREATE CONSTRAINT TRIGGER escrow_delivery_consistency AFTER INSERT ON delivery_proofs DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION escrow_proof_final();
CREATE FUNCTION escrow_lock_final() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.kind='OTP_LOCKED' AND NOT EXISTS(SELECT 1 FROM order_escrows e JOIN rider_missions m ON m."orderId"=e."orderId" WHERE m.id=NEW."missionId" AND e."missionId"=m.id AND e.state='DISPUTED') THEN RAISE EXCEPTION 'OTP lock requires escrow dispute'; END IF;
 RETURN NULL;
END; $$;
CREATE CONSTRAINT TRIGGER escrow_lock_consistency AFTER INSERT ON mission_incidents DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION escrow_lock_final();
CREATE FUNCTION protected_escrow_reversal() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW."reversalOfId" IS NOT NULL AND (EXISTS(SELECT 1 FROM payment_intents WHERE "journalId"=NEW."reversalOfId") OR EXISTS(SELECT 1 FROM order_escrows WHERE NEW."reversalOfId" IN ("allocationJournalId","releaseJournalId","disputeJournalId"))) THEN RAISE EXCEPTION 'Use domain refund or dispute workflow, not generic reversal'; END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER escrow_no_generic_reversal BEFORE INSERT ON ledger_journals FOR EACH ROW EXECUTE FUNCTION protected_escrow_reversal();
