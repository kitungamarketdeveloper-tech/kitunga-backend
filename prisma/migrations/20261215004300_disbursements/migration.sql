-- Add payout fee income and domain-specific refund journals.
DO $$ DECLARE c record; BEGIN
 FOR c IN SELECT conname FROM pg_constraint WHERE conrelid='ledger_accounts'::regclass AND contype='c' AND position('PLATFORM_COMMISSION_REVENUE' in pg_get_constraintdef(oid))>0
 LOOP EXECUTE format('ALTER TABLE ledger_accounts DROP CONSTRAINT %I',c.conname); END LOOP;
END $$;
ALTER TABLE ledger_accounts ADD CONSTRAINT ledger_account_scope_valid_v2 CHECK (
 (kind IN ('PSP_CLEARING','BANK_CASH','PLATFORM_COMMISSION_REVENUE','DELIVERY_REVENUE','PAYOUT_FEE_REVENUE','PSP_FEE_EXPENSE','RIDER_EXPENSE') AND "scopeKey"='PLATFORM' AND "ownerId" IS NULL AND "checkoutId" IS NULL)
 OR (kind IN ('FARMER_AVAILABLE','FARMER_ESCROW','FARMER_PAYOUT_PENDING','FARMER_DISPUTED','RIDER_PAYABLE') AND "ownerId" IS NOT NULL AND "scopeKey"="ownerId" AND "checkoutId" IS NULL)
 OR (kind IN ('CUSTOMER_ESCROW','CUSTOMER_REFUND_PENDING') AND "checkoutId" IS NOT NULL AND "scopeKey"="checkoutId" AND "ownerId" IS NULL)),
 ADD CONSTRAINT ledger_account_nonnegative_policy CHECK(nonnegative=(kind NOT IN ('PLATFORM_COMMISSION_REVENUE','DELIVERY_REVENUE','PAYOUT_FEE_REVENUE','PSP_FEE_EXPENSE','RIDER_EXPENSE')));
ALTER TABLE ledger_journals DROP CONSTRAINT ledger_source_valid;
ALTER TABLE ledger_journals ADD CONSTRAINT ledger_source_valid CHECK("sourceType" IN ('PAYMENT_CAPTURE','ESCROW_ALLOCATE','ESCROW_RELEASE','REFUND','REFUND_RESERVE','REFUND_RESTORE','FARMER_PAYOUT_RESERVE','FARMER_PAYOUT_SETTLE','FARMER_PAYOUT_RESTORE','RIDER_ACCRUAL','RIDER_SETTLEMENT','PSP_SETTLEMENT','PSP_FEE','DISPUTE_HOLD','DISPUTE_RELEASE','REVERSAL'));
CREATE TABLE withdrawal_rules(
 id TEXT PRIMARY KEY,currency TEXT NOT NULL CHECK(currency IN ('USD','CDF')),
 "fixedFee" BIGINT NOT NULL CHECK("fixedFee">=0),minimum BIGINT NOT NULL CHECK(minimum>"fixedFee"),
 maximum BIGINT NOT NULL CHECK(maximum>=minimum), "dailyLimit" BIGINT NOT NULL CHECK("dailyLimit" BETWEEN maximum AND 9000000000000000),
 current BOOLEAN NOT NULL DEFAULT true,"createdBy" TEXT NOT NULL,"createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,"retiredAt" TIMESTAMP(3),
 CHECK(current=("retiredAt" IS NULL))
);
CREATE UNIQUE INDEX withdrawal_rule_current ON withdrawal_rules(currency) WHERE current;
CREATE INDEX "withdrawal_rules_currency_createdAt_idx" ON withdrawal_rules(currency,"createdAt");
CREATE TRIGGER withdrawal_rule_retire_only BEFORE UPDATE OR DELETE ON withdrawal_rules FOR EACH ROW EXECUTE FUNCTION delivery_tariff_retire_only();
CREATE TABLE disbursements(
 id TEXT PRIMARY KEY,kind TEXT NOT NULL CHECK(kind IN ('WITHDRAWAL','REFUND')),
 "ownerId" TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT ON UPDATE CASCADE,
 "destinationId" TEXT REFERENCES payout_destinations(id) ON DELETE RESTRICT ON UPDATE CASCADE,
 "destinationHash" TEXT CHECK("destinationHash" ~ '^[0-9a-f]{64}$'),"ruleId" TEXT REFERENCES withdrawal_rules(id) ON DELETE RESTRICT ON UPDATE CASCADE,
 "paymentId" TEXT UNIQUE REFERENCES payment_intents(id) ON DELETE RESTRICT ON UPDATE CASCADE,
 currency TEXT NOT NULL CHECK(currency IN ('USD','CDF')),gross BIGINT NOT NULL CHECK(gross BETWEEN 1 AND 9000000000000000),
 fee BIGINT NOT NULL CHECK(fee>=0 AND fee<gross),net BIGINT NOT NULL CHECK(net=gross-fee),
 provider TEXT NOT NULL CHECK(provider IN ('mock','cinetpay','flexpaie')),"providerReference" TEXT,
 state TEXT NOT NULL CHECK(state IN ('RESERVED','INITIATING','PENDING','UNKNOWN','SUCCEEDED','FAILED','CANCELLED')),
 "reserveJournalId" TEXT NOT NULL UNIQUE REFERENCES ledger_journals(id) ON DELETE RESTRICT ON UPDATE CASCADE,
 "finalJournalId" TEXT UNIQUE REFERENCES ledger_journals(id) ON DELETE RESTRICT ON UPDATE CASCADE,
 "requestedBy" TEXT NOT NULL,reason TEXT,"dispatchedBy" TEXT,"createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,"dispatchedAt" TIMESTAMP(3),"settledAt" TIMESTAMP(3),
 UNIQUE(provider,"providerReference"),
 CHECK ((kind='WITHDRAWAL' AND "destinationId" IS NOT NULL AND "destinationHash" IS NOT NULL AND "ruleId" IS NOT NULL AND "paymentId" IS NULL AND "requestedBy"="ownerId" AND reason IS NULL)
 OR (kind='REFUND' AND "destinationId" IS NULL AND "destinationHash" IS NULL AND "ruleId" IS NULL AND "paymentId" IS NOT NULL AND fee=0 AND reason IS NOT NULL AND char_length(btrim(reason)) BETWEEN 5 AND 500)),
 CHECK ((state IN ('SUCCEEDED','FAILED','CANCELLED'))=("finalJournalId" IS NOT NULL)),
 CHECK ((state IN ('SUCCEEDED','FAILED','CANCELLED'))=("settledAt" IS NOT NULL)),
 CHECK ((state IN ('RESERVED','CANCELLED'))=("dispatchedAt" IS NULL)), CHECK (("dispatchedAt" IS NULL)=("dispatchedBy" IS NULL)),
 CHECK (kind<>'REFUND' OR "dispatchedBy" IS NULL OR "dispatchedBy"<>"requestedBy"),
 CHECK (state NOT IN ('SUCCEEDED','FAILED') OR "providerReference" IS NOT NULL),
 CHECK ("providerReference" IS NULL OR char_length("providerReference") BETWEEN 1 AND 128)
);
CREATE INDEX "disbursements_ownerId_createdAt_idx" ON disbursements("ownerId","createdAt");
CREATE INDEX "disbursements_state_createdAt_idx" ON disbursements(state,"createdAt");
CREATE TABLE disbursement_observations(
 id TEXT PRIMARY KEY,"disbursementId" TEXT NOT NULL REFERENCES disbursements(id) ON DELETE RESTRICT ON UPDATE CASCADE,
 "providerState" TEXT NOT NULL CHECK("providerState" IN ('PENDING','UNKNOWN','SUCCESS','FAILED')),"providerReference" TEXT,
 "observedCurrency" TEXT,"observedAmount" BIGINT,disposition TEXT NOT NULL CHECK(disposition IN ('PENDING','UNKNOWN','MISMATCH','SUCCEEDED','FAILED','TERMINAL_IGNORED','CONTRADICTION')),
 "actorId" TEXT NOT NULL,"createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "disbursement_observations_disbursementId_createdAt_idx" ON disbursement_observations("disbursementId","createdAt");
CREATE TRIGGER disbursement_observation_immutable BEFORE UPDATE OR DELETE ON disbursement_observations FOR EACH ROW EXECUTE FUNCTION immutable_order_snapshot();
CREATE FUNCTION disbursement_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE cid text; source_kind text; pending_kind text; scope_id text; reserve_type text; final_type text; expected jsonb;
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Disbursement history immutable'; END IF;
 IF NEW.kind='WITHDRAWAL' THEN
  source_kind:='FARMER_AVAILABLE'; pending_kind:='FARMER_PAYOUT_PENDING';scope_id:=NEW."ownerId";reserve_type:='FARMER_PAYOUT_RESERVE';
 ELSE
  SELECT "checkoutId" INTO cid FROM payment_intents WHERE id=NEW."paymentId";
  source_kind:='CUSTOMER_ESCROW';pending_kind:='CUSTOMER_REFUND_PENDING';scope_id:=cid;reserve_type:='REFUND_RESERVE';
 END IF;
 IF TG_OP='INSERT' THEN
  IF NEW.state<>'RESERVED' OR NEW."providerReference" IS NOT NULL THEN RAISE EXCEPTION 'Invalid reservation state'; END IF;
  IF NEW.kind='WITHDRAWAL' THEN
   IF NOT EXISTS(SELECT 1 FROM payout_destinations d JOIN mobile_money_operators op ON op.code=d."operatorCode" JOIN users u ON u.id=d."userId" JOIN partner_profiles p ON p."userId"=u.id AND p.role='FARMER'
    JOIN withdrawal_rules r ON r.id=NEW."ruleId" WHERE d.id=NEW."destinationId" AND d."userId"=NEW."ownerId" AND d.status='VERIFIED' AND d."protectedUntil"<=CURRENT_TIMESTAMP AND op.active AND u.active AND u.role='FARMER' AND p.revision=d."profileRevision"
    AND r.current AND r.currency=NEW.currency AND r."fixedFee"=NEW.fee AND NEW.gross BETWEEN r.minimum AND r.maximum
    AND NEW.gross+(SELECT COALESCE(sum(x.gross),0) FROM disbursements x WHERE x.kind='WITHDRAWAL' AND x."ownerId"=NEW."ownerId" AND x.currency=NEW.currency AND x."createdAt">=date_trunc('day',CURRENT_TIMESTAMP AT TIME ZONE 'UTC'))<=r."dailyLimit"
    AND EXISTS(SELECT 1 FROM kyc_requests k WHERE k."userId"=u.id AND k.role='FARMER' AND k.revision=p.revision AND k.status='APPROVED' AND k."policyVersion"=2)
    AND EXISTS(SELECT 1 FROM financial_authorizations a WHERE a."userId"=u.id AND a."intentId"=NEW.id AND a."destinationId"=d.id AND a."amountMinor"=NEW.gross AND a.currency=NEW.currency AND a."consumedAt">=date_trunc('milliseconds',CURRENT_TIMESTAMP) AND a."consumedAt"<a."expiresAt"))
   THEN RAISE EXCEPTION 'Withdrawal requires eligible destination, rule and consumed financial grant'; END IF;
  ELSE
   IF NOT EXISTS(SELECT 1 FROM payment_intents p JOIN checkouts c ON c.id=p."checkoutId" WHERE p.id=NEW."paymentId" AND p.state='CAPTURED_REVIEW' AND p."journalId" IS NOT NULL AND p."providerReference" IS NOT NULL AND p.provider=NEW.provider AND p.amount=NEW.gross AND p.currency=NEW.currency AND c."customerId"=NEW."ownerId" AND c.status IN ('CANCELLED','EXPIRED'))
    OR EXISTS(SELECT 1 FROM order_escrows WHERE "paymentId"=NEW."paymentId") THEN RAISE EXCEPTION 'Refund requires unallocated late capture and closed checkout'; END IF;
  END IF;
  IF NOT escrow_exact_journal(NEW."reserveJournalId",reserve_type,NEW.id,NEW.currency,jsonb_build_array(jsonb_build_array(source_kind,scope_id,'DEBIT',NEW.gross::text),jsonb_build_array(pending_kind,scope_id,'CREDIT',NEW.gross::text))) THEN RAISE EXCEPTION 'Invalid disbursement reservation journal'; END IF;
 ELSE
  IF OLD.state IN ('SUCCEEDED','FAILED','CANCELLED') OR (to_jsonb(OLD)-'state'-'providerReference'-'finalJournalId'-'settledAt'-'dispatchedBy'-'dispatchedAt') IS DISTINCT FROM (to_jsonb(NEW)-'state'-'providerReference'-'finalJournalId'-'settledAt'-'dispatchedBy'-'dispatchedAt')
   OR (OLD."providerReference" IS NOT NULL AND OLD."providerReference" IS DISTINCT FROM NEW."providerReference")
   OR (OLD.state<>'RESERVED' AND (OLD."dispatchedAt" IS DISTINCT FROM NEW."dispatchedAt" OR OLD."dispatchedBy" IS DISTINCT FROM NEW."dispatchedBy"))
   OR NOT ((OLD.state='RESERVED' AND NEW.state IN ('INITIATING','CANCELLED')) OR (OLD.state IN ('INITIATING','PENDING','UNKNOWN') AND NEW.state IN ('PENDING','UNKNOWN','SUCCEEDED','FAILED')))
  THEN RAISE EXCEPTION 'Invalid disbursement transition'; END IF;
  IF NEW.state IN ('SUCCEEDED','FAILED','CANCELLED') THEN
   IF NEW.state='SUCCEEDED' THEN
    final_type:=CASE WHEN NEW.kind='WITHDRAWAL' THEN 'FARMER_PAYOUT_SETTLE' ELSE 'REFUND' END;
    expected:=jsonb_build_array(jsonb_build_array(pending_kind,scope_id,'DEBIT',NEW.gross::text),jsonb_build_array('PSP_CLEARING','PLATFORM','CREDIT',NEW.net::text),jsonb_build_array('PAYOUT_FEE_REVENUE','PLATFORM','CREDIT',NEW.fee::text));
   ELSE
    final_type:=CASE WHEN NEW.kind='WITHDRAWAL' THEN 'FARMER_PAYOUT_RESTORE' ELSE 'REFUND_RESTORE' END;
    expected:=jsonb_build_array(jsonb_build_array(pending_kind,scope_id,'DEBIT',NEW.gross::text),jsonb_build_array(source_kind,scope_id,'CREDIT',NEW.gross::text));
   END IF;
   IF NOT escrow_exact_journal(NEW."finalJournalId",final_type,NEW.id,NEW.currency,expected) THEN RAISE EXCEPTION 'Invalid disbursement settlement journal'; END IF;
  END IF;
 END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER disbursement_protection BEFORE INSERT OR UPDATE OR DELETE ON disbursements FOR EACH ROW EXECUTE FUNCTION disbursement_guard();
CREATE FUNCTION disbursement_final() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.state IN ('SUCCEEDED','FAILED') AND NOT EXISTS(SELECT 1 FROM disbursement_observations o WHERE o."disbursementId"=NEW.id AND o."providerState"=CASE WHEN NEW.state='SUCCEEDED' THEN 'SUCCESS' ELSE 'FAILED' END AND o.disposition=NEW.state AND o."providerReference"=NEW."providerReference" AND o."observedCurrency"=NEW.currency AND o."observedAmount"=NEW.net)
 THEN RAISE EXCEPTION 'Disbursement settlement requires matching verification'; END IF;
 RETURN NULL;
END; $$;
CREATE CONSTRAINT TRIGGER disbursement_consistency AFTER INSERT OR UPDATE ON disbursements DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION disbursement_final();
CREATE FUNCTION protected_disbursement_reversal() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW."reversalOfId" IS NOT NULL AND EXISTS(SELECT 1 FROM disbursements WHERE NEW."reversalOfId" IN ("reserveJournalId","finalJournalId")) THEN RAISE EXCEPTION 'Disbursement journals require domain correction'; END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER disbursement_no_generic_reversal BEFORE INSERT ON ledger_journals FOR EACH ROW EXECUTE FUNCTION protected_disbursement_reversal();
