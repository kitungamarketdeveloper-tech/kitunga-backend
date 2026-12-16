-- Correct the OLD trigger record collision without rewriting alpha.34.
CREATE OR REPLACE FUNCTION ledger_seal() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE debits numeric; credits numeric; n integer; original record; line record;
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Ledger journals are immutable'; END IF;
 IF TG_OP='INSERT' THEN
  IF NEW.state<>'DRAFT' THEN RAISE EXCEPTION 'Journal must begin as draft'; END IF;
  RETURN NEW;
 END IF;
 IF OLD.state<>'DRAFT' OR NEW.state<>'POSTED' OR NEW."postedAt" IS NULL OR (to_jsonb(OLD)-'state'-'postedAt') IS DISTINCT FROM (to_jsonb(NEW)-'state'-'postedAt') THEN RAISE EXCEPTION 'Posted journal is immutable'; END IF;
 SELECT count(*),COALESCE(sum(amount) FILTER(WHERE side='DEBIT'),0),COALESCE(sum(amount) FILTER(WHERE side='CREDIT'),0) INTO n,debits,credits FROM ledger_entries WHERE "journalId"=NEW.id;
 IF n<2 OR n>100 OR debits<>credits OR debits<=0 OR debits>9000000000000000 THEN RAISE EXCEPTION 'Unbalanced ledger journal'; END IF;
 IF NEW."reversalOfId" IS NOT NULL THEN
  SELECT * INTO original FROM ledger_journals WHERE id=NEW."reversalOfId";
  IF NOT FOUND OR original.state<>'POSTED' OR original.currency<>NEW.currency OR original."sourceType"='REVERSAL' OR NEW."sourceId"<>original.id
  OR n<>(SELECT count(*) FROM ledger_entries WHERE "journalId"=original.id)
  OR EXISTS(SELECT 1 FROM ledger_entries e WHERE e."journalId"=NEW.id AND NOT EXISTS(SELECT 1 FROM ledger_entries original_entry WHERE original_entry."journalId"=original.id AND original_entry."accountId"=e."accountId" AND original_entry.amount=e.amount AND original_entry.side<>e.side))
  THEN RAISE EXCEPTION 'Reversal must exactly invert original journal'; END IF;
 END IF;
 -- Atomic row updates acquire locks in deterministic order. Account checks
 -- prevent overdrafts even for concurrent transactions; no read/modify/write race.
 FOR line IN SELECT * FROM ledger_entries WHERE "journalId"=NEW.id ORDER BY "accountId" LOOP
  UPDATE ledger_accounts SET "debitTotal"="debitTotal"+CASE WHEN line.side='DEBIT' THEN line.amount ELSE 0 END,
   "creditTotal"="creditTotal"+CASE WHEN line.side='CREDIT' THEN line.amount ELSE 0 END WHERE id=line."accountId";
 END LOOP;
 RETURN NEW;
END; $$;

DO $$ DECLARE c record; BEGIN
 FOR c IN SELECT conname FROM pg_constraint WHERE conrelid='ledger_accounts'::regclass AND contype='c' AND position('FARMER_AVAILABLE' in pg_get_constraintdef(oid))>0
 LOOP EXECUTE format('ALTER TABLE ledger_accounts DROP CONSTRAINT %I',c.conname); END LOOP;
END $$;
ALTER TABLE ledger_accounts ADD CONSTRAINT ledger_account_scope_valid CHECK (
 (kind IN ('PSP_CLEARING','BANK_CASH','PLATFORM_COMMISSION_REVENUE','DELIVERY_REVENUE','PSP_FEE_EXPENSE','RIDER_EXPENSE') AND "scopeKey"='PLATFORM' AND "ownerId" IS NULL AND "checkoutId" IS NULL)
 OR (kind IN ('FARMER_AVAILABLE','FARMER_ESCROW','FARMER_PAYOUT_PENDING','FARMER_DISPUTED','RIDER_PAYABLE') AND "ownerId" IS NOT NULL AND "scopeKey"="ownerId" AND "checkoutId" IS NULL)
 OR (kind IN ('CUSTOMER_ESCROW','CUSTOMER_REFUND_PENDING') AND "checkoutId" IS NOT NULL AND "scopeKey"="checkoutId" AND "ownerId" IS NULL));
CREATE TABLE commission_rules (
 id TEXT PRIMARY KEY, segment TEXT NOT NULL CHECK(segment IN ('B2C','B2B')), currency TEXT NOT NULL CHECK(currency IN ('USD','CDF')),
 "fixedFee" BIGINT NOT NULL CHECK("fixedFee" BETWEEN 0 AND 9000000000000000),
 "rateBps" INTEGER NOT NULL CHECK("rateBps" BETWEEN 0 AND 10000),
 current BOOLEAN NOT NULL DEFAULT true,"createdBy" TEXT NOT NULL,"createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,"retiredAt" TIMESTAMP(3),
 CHECK(current=("retiredAt" IS NULL))
);
CREATE UNIQUE INDEX commission_current_rule ON commission_rules(segment,currency) WHERE current;
CREATE INDEX "commission_rules_segment_currency_createdAt_idx" ON commission_rules(segment,currency,"createdAt");
CREATE TRIGGER commission_rule_retire_only BEFORE UPDATE OR DELETE ON commission_rules FOR EACH ROW EXECUTE FUNCTION delivery_tariff_retire_only();
CREATE TABLE order_commissions (
 "orderId" TEXT PRIMARY KEY REFERENCES farmer_orders(id) ON DELETE RESTRICT ON UPDATE CASCADE,
 "ruleId" TEXT NOT NULL REFERENCES commission_rules(id) ON DELETE RESTRICT ON UPDATE CASCADE,
 currency TEXT NOT NULL CHECK(currency IN ('USD','CDF')),segment TEXT NOT NULL CHECK(segment IN ('B2C','B2B')),
 gross BIGINT NOT NULL CHECK(gross BETWEEN 1 AND 9000000000000000),
 "fixedFee" BIGINT NOT NULL CHECK("fixedFee" BETWEEN 0 AND 9000000000000000),
 "rateBps" INTEGER NOT NULL CHECK("rateBps" BETWEEN 0 AND 10000),
 commission BIGINT NOT NULL CHECK(commission BETWEEN 0 AND gross),
 net BIGINT NOT NULL CHECK(net=gross-commission),
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CHECK(commission::numeric="fixedFee"::numeric+floor((gross::numeric*"rateBps"+5000)/10000))
);
CREATE INDEX "order_commissions_ruleId_idx" ON order_commissions("ruleId");
CREATE TRIGGER order_commission_immutable BEFORE UPDATE OR DELETE ON order_commissions FOR EACH ROW EXECUTE FUNCTION immutable_order_snapshot();
CREATE FUNCTION order_commission_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM farmer_orders o JOIN checkouts c ON c.id=o."checkoutId" JOIN delivery_quotes d ON d."checkoutId"=c.id JOIN commission_rules r ON r.id=NEW."ruleId"
 WHERE o.id=NEW."orderId" AND c.status='DELIVERY_QUOTED' AND c."expiresAt">CURRENT_TIMESTAMP
 AND o.subtotal=NEW.gross AND c.currency=NEW.currency AND c.segment=NEW.segment
 AND r.current AND r.currency=NEW.currency AND r.segment=NEW.segment AND r."fixedFee"=NEW."fixedFee" AND r."rateBps"=NEW."rateBps")
 THEN RAISE EXCEPTION 'Commission does not match current quoted order and rule'; END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER order_commission_valid BEFORE INSERT ON order_commissions FOR EACH ROW EXECUTE FUNCTION order_commission_guard();
CREATE FUNCTION order_commission_complete() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE checkout_id text; n integer; m integer; rules integer;
BEGIN
 SELECT "checkoutId" INTO checkout_id FROM farmer_orders WHERE id=NEW."orderId";
 SELECT count(*) INTO n FROM farmer_orders WHERE "checkoutId"=checkout_id;
 SELECT count(*),count(DISTINCT s."ruleId") INTO m,rules FROM order_commissions s JOIN farmer_orders o ON o.id=s."orderId" WHERE o."checkoutId"=checkout_id;
 IF n<>m OR rules<>1 THEN RAISE EXCEPTION 'Incomplete checkout commission snapshots'; END IF;
 RETURN NULL;
END; $$;
CREATE CONSTRAINT TRIGGER order_commission_all_orders AFTER INSERT ON order_commissions DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION order_commission_complete();
