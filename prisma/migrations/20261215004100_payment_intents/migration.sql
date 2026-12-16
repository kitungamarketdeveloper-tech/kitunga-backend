CREATE TABLE payment_intents (
 id TEXT PRIMARY KEY,"checkoutId" TEXT NOT NULL UNIQUE REFERENCES checkouts(id) ON DELETE RESTRICT ON UPDATE CASCADE,
 "requestId" TEXT NOT NULL,provider TEXT NOT NULL CHECK(provider IN ('mock','cinetpay','flexpaie')),
 "operatorCode" TEXT NOT NULL REFERENCES mobile_money_operators(code) ON DELETE RESTRICT ON UPDATE CASCADE,
 "payerHash" TEXT NOT NULL CHECK("payerHash" ~ '^[0-9a-f]{64}$'),
 currency TEXT NOT NULL CHECK(currency IN ('USD','CDF')),amount BIGINT NOT NULL CHECK(amount BETWEEN 1 AND 9000000000000000),
 state TEXT NOT NULL CHECK(state IN ('INITIATING','PENDING','UNKNOWN','FAILED','CAPTURED','CAPTURED_REVIEW')),
 "providerReference" TEXT,"journalId" TEXT UNIQUE REFERENCES ledger_journals(id) ON DELETE RESTRICT ON UPDATE CASCADE,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,"updatedAt" TIMESTAMP(3) NOT NULL,"capturedAt" TIMESTAMP(3),
 UNIQUE(provider,"providerReference"),
 CHECK ((state IN ('CAPTURED','CAPTURED_REVIEW'))=("journalId" IS NOT NULL)),
 CHECK ((state IN ('CAPTURED','CAPTURED_REVIEW'))=("capturedAt" IS NOT NULL)),
 CHECK (state NOT IN ('CAPTURED','CAPTURED_REVIEW') OR "providerReference" IS NOT NULL),
 CHECK ("providerReference" IS NULL OR char_length("providerReference") BETWEEN 1 AND 128)
);
CREATE INDEX "payment_intents_state_createdAt_idx" ON payment_intents(state,"createdAt");
CREATE TABLE payment_observations (
 id TEXT PRIMARY KEY,"paymentId" TEXT NOT NULL REFERENCES payment_intents(id) ON DELETE RESTRICT ON UPDATE CASCADE,
 source TEXT NOT NULL CHECK(source IN ('WEBHOOK','REFRESH')),
 "eventId" TEXT NOT NULL,"eventHash" TEXT NOT NULL CHECK("eventHash" ~ '^[0-9a-f]{64}$'),
 "providerState" TEXT NOT NULL CHECK("providerState" IN ('PENDING','FAILED','SUCCESS','UNKNOWN')),
 "providerReference" TEXT,"observedCurrency" TEXT,"observedAmount" BIGINT,
 disposition TEXT NOT NULL CHECK(disposition IN ('PENDING','FAILED','UNKNOWN','MISMATCH','CAPTURED','CAPTURED_REVIEW','ALREADY_CAPTURED','TERMINAL_IGNORED')),
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,UNIQUE(source,"eventId")
);
CREATE INDEX "payment_observations_paymentId_createdAt_idx" ON payment_observations("paymentId","createdAt");
CREATE TRIGGER payment_observation_immutable BEFORE UPDATE OR DELETE ON payment_observations FOR EACH ROW EXECUTE FUNCTION immutable_order_snapshot();
CREATE FUNCTION payment_intent_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Payment history immutable'; END IF;
 IF TG_OP='INSERT' THEN
  IF NEW.state<>'INITIATING' OR NEW."providerReference" IS NOT NULL OR NOT EXISTS(
   SELECT 1 FROM checkouts c JOIN mobile_money_operators m ON m.code=NEW."operatorCode" WHERE c.id=NEW."checkoutId" AND c.status='DELIVERY_QUOTED' AND c."expiresAt">CURRENT_TIMESTAMP AND c.currency=NEW.currency AND c."totalAmount"=NEW.amount AND m.active
   AND EXISTS(SELECT 1 FROM farmer_orders o WHERE o."checkoutId"=c.id)
   AND NOT EXISTS(SELECT 1 FROM farmer_orders o LEFT JOIN order_commissions s ON s."orderId"=o.id WHERE o."checkoutId"=c.id AND s."orderId" IS NULL))
  THEN RAISE EXCEPTION 'Invalid payment initiation'; END IF;
 ELSE
  IF OLD.state IN ('CAPTURED','CAPTURED_REVIEW') OR (to_jsonb(OLD)-'state'-'providerReference'-'journalId'-'capturedAt'-'updatedAt') IS DISTINCT FROM (to_jsonb(NEW)-'state'-'providerReference'-'journalId'-'capturedAt'-'updatedAt')
   OR (OLD."providerReference" IS NOT NULL AND OLD."providerReference" IS DISTINCT FROM NEW."providerReference")
   OR NEW.state='INITIATING' OR (OLD.state='FAILED' AND NEW.state NOT IN ('FAILED','CAPTURED','CAPTURED_REVIEW'))
  THEN RAISE EXCEPTION 'Invalid payment transition'; END IF;
  IF NEW.state IN ('CAPTURED','CAPTURED_REVIEW') AND NOT EXISTS(
   SELECT 1 FROM ledger_journals j WHERE j.id=NEW."journalId" AND j.state='POSTED' AND j."sourceType"='PAYMENT_CAPTURE' AND j."sourceId"=NEW.id AND j.currency=NEW.currency
   AND (SELECT count(*) FROM ledger_entries e WHERE e."journalId"=j.id)=2
   AND EXISTS(SELECT 1 FROM ledger_entries e JOIN ledger_accounts a ON a.id=e."accountId" WHERE e."journalId"=j.id AND e.side='DEBIT' AND e.amount=NEW.amount AND a.kind='PSP_CLEARING' AND a.currency=NEW.currency)
   AND EXISTS(SELECT 1 FROM ledger_entries e JOIN ledger_accounts a ON a.id=e."accountId" WHERE e."journalId"=j.id AND e.side='CREDIT' AND e.amount=NEW.amount AND a.kind='CUSTOMER_ESCROW' AND a."checkoutId"=NEW."checkoutId" AND a.currency=NEW.currency))
  THEN RAISE EXCEPTION 'Capture requires exact posted journal'; END IF;
 END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER payment_intent_protection BEFORE INSERT OR UPDATE OR DELETE ON payment_intents FOR EACH ROW EXECUTE FUNCTION payment_intent_guard();
ALTER TABLE checkouts DROP CONSTRAINT checkout_delivery_status, DROP CONSTRAINT checkout_delivery_closed, DROP CONSTRAINT checkout_delivery_amounts;
ALTER TABLE checkouts ADD CONSTRAINT checkout_delivery_status CHECK(status IN ('AWAITING_DELIVERY_QUOTE','DELIVERY_QUOTED','PAYMENT_CAPTURED','CANCELLED','EXPIRED')),
 ADD CONSTRAINT checkout_delivery_closed CHECK((status IN ('AWAITING_DELIVERY_QUOTE','DELIVERY_QUOTED','PAYMENT_CAPTURED'))=("closedAt" IS NULL)),
 ADD CONSTRAINT checkout_delivery_amounts CHECK (
 ( "deliveryFee" IS NULL AND "totalAmount" IS NULL AND status IN ('AWAITING_DELIVERY_QUOTE','CANCELLED','EXPIRED'))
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
 RAISE EXCEPTION 'Invalid checkout transition';
END; $$;


CREATE FUNCTION payment_capture_consistency() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.state='CAPTURED' AND NOT EXISTS(SELECT 1 FROM checkouts WHERE id=NEW."checkoutId" AND status='PAYMENT_CAPTURED') THEN RAISE EXCEPTION 'Captured payment requires captured checkout'; END IF;
 IF NEW.state IN ('CAPTURED','CAPTURED_REVIEW') AND NOT EXISTS(
  SELECT 1 FROM payment_observations o WHERE o."paymentId"=NEW.id AND o."providerState"='SUCCESS'
  AND o."providerReference"=NEW."providerReference" AND o."observedCurrency"=NEW.currency AND o."observedAmount"=NEW.amount AND o.disposition=NEW.state
 ) THEN RAISE EXCEPTION 'Capture requires matching verification observation'; END IF;
 RETURN NULL;
END; $$;
CREATE CONSTRAINT TRIGGER payment_capture_final AFTER INSERT OR UPDATE ON payment_intents DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION payment_capture_consistency();
