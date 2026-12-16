CREATE SEQUENCE kitunga_ledger_reference_seq AS BIGINT;
CREATE TABLE ledger_accounts (
 id TEXT PRIMARY KEY, kind TEXT NOT NULL, currency TEXT NOT NULL CHECK(currency IN ('USD','CDF')),
 "scopeKey" TEXT NOT NULL, "ownerId" TEXT REFERENCES users(id) ON DELETE RESTRICT ON UPDATE CASCADE,
 "checkoutId" TEXT REFERENCES checkouts(id) ON DELETE RESTRICT ON UPDATE CASCADE,
 "normalSide" TEXT NOT NULL CHECK("normalSide" IN ('DEBIT','CREDIT')), nonnegative BOOLEAN NOT NULL,
 "debitTotal" NUMERIC(38,0) NOT NULL DEFAULT 0 CHECK("debitTotal">=0),
 "creditTotal" NUMERIC(38,0) NOT NULL DEFAULT 0 CHECK("creditTotal">=0),
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(kind,currency,"scopeKey"),
 CHECK ((kind IN ('PSP_CLEARING','BANK_CASH','PLATFORM_COMMISSION_REVENUE','DELIVERY_REVENUE','PSP_FEE_EXPENSE','RIDER_EXPENSE') AND "scopeKey"='PLATFORM' AND "ownerId" IS NULL AND "checkoutId" IS NULL)
 OR (kind IN ('FARMER_AVAILABLE','FARMER_PAYOUT_PENDING','FARMER_DISPUTED','RIDER_PAYABLE') AND "ownerId" IS NOT NULL AND "scopeKey"="ownerId" AND "checkoutId" IS NULL)
 OR (kind IN ('CUSTOMER_ESCROW','CUSTOMER_REFUND_PENDING') AND "checkoutId" IS NOT NULL AND "scopeKey"="checkoutId" AND "ownerId" IS NULL)),
 CHECK (("normalSide"='DEBIT')=(kind IN ('PSP_CLEARING','BANK_CASH','PSP_FEE_EXPENSE','RIDER_EXPENSE'))),
 CHECK (nonnegative=(kind NOT IN ('PLATFORM_COMMISSION_REVENUE','DELIVERY_REVENUE','PSP_FEE_EXPENSE','RIDER_EXPENSE'))),
 CHECK (NOT nonnegative OR CASE WHEN "normalSide"='DEBIT' THEN "debitTotal">="creditTotal" ELSE "creditTotal">="debitTotal" END)
);
CREATE INDEX "ledger_accounts_ownerId_currency_idx" ON ledger_accounts("ownerId",currency);
CREATE INDEX "ledger_accounts_checkoutId_idx" ON ledger_accounts("checkoutId");
CREATE TABLE ledger_journals (
 id TEXT PRIMARY KEY, reference TEXT NOT NULL UNIQUE, currency TEXT NOT NULL CHECK(currency IN ('USD','CDF')),
 "sourceType" TEXT NOT NULL CHECK("sourceType" IN ('PAYMENT_CAPTURE','ESCROW_RELEASE','REFUND','FARMER_PAYOUT_RESERVE','FARMER_PAYOUT_SETTLE','FARMER_PAYOUT_RESTORE','RIDER_ACCRUAL','RIDER_SETTLEMENT','PSP_SETTLEMENT','PSP_FEE','DISPUTE_HOLD','DISPUTE_RELEASE','REVERSAL')),
 "sourceId" TEXT NOT NULL CHECK(char_length("sourceId") BETWEEN 1 AND 128 AND btrim("sourceId")="sourceId"),
 "payloadHash" TEXT NOT NULL CHECK("payloadHash" ~ '^[0-9a-f]{64}$'),
 memo TEXT NOT NULL CHECK(char_length(btrim(memo)) BETWEEN 5 AND 500),
 state TEXT NOT NULL DEFAULT 'DRAFT' CHECK(state IN ('DRAFT','POSTED')),
 "reversalOfId" TEXT UNIQUE REFERENCES ledger_journals(id) ON DELETE RESTRICT ON UPDATE CASCADE,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,"postedAt" TIMESTAMP(3),
 UNIQUE("sourceType","sourceId",currency),
 CHECK ((state='POSTED')=("postedAt" IS NOT NULL)),
 CHECK (("sourceType"='REVERSAL')=("reversalOfId" IS NOT NULL)),
 CHECK ("reversalOfId" IS NULL OR "reversalOfId"<>id)
);
CREATE INDEX "ledger_journals_currency_postedAt_idx" ON ledger_journals(currency,"postedAt");
CREATE TABLE ledger_entries (
 id TEXT PRIMARY KEY,"journalId" TEXT NOT NULL REFERENCES ledger_journals(id) ON DELETE RESTRICT ON UPDATE CASCADE,
 "accountId" TEXT NOT NULL REFERENCES ledger_accounts(id) ON DELETE RESTRICT ON UPDATE CASCADE,
 side TEXT NOT NULL CHECK(side IN ('DEBIT','CREDIT')),amount BIGINT NOT NULL CHECK(amount BETWEEN 1 AND 9000000000000000),
 UNIQUE("journalId","accountId")
);
CREATE INDEX "ledger_entries_accountId_journalId_idx" ON ledger_entries("accountId","journalId");
CREATE FUNCTION ledger_account_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Ledger accounts are immutable'; END IF;
 IF TG_OP='INSERT' THEN
  IF NEW."debitTotal"<>0 OR NEW."creditTotal"<>0 THEN RAISE EXCEPTION 'Account must start at zero'; END IF;
  IF NEW."ownerId" IS NOT NULL AND NOT EXISTS(SELECT 1 FROM users WHERE id=NEW."ownerId" AND role=CASE WHEN NEW.kind='RIDER_PAYABLE' THEN 'RIDER' ELSE 'FARMER' END) THEN RAISE EXCEPTION 'Account owner role mismatch'; END IF;
  IF NEW."checkoutId" IS NOT NULL AND NOT EXISTS(SELECT 1 FROM checkouts WHERE id=NEW."checkoutId" AND currency=NEW.currency) THEN RAISE EXCEPTION 'Account checkout currency mismatch'; END IF;
 ELSE
  IF pg_trigger_depth()<2 OR (to_jsonb(OLD)-'debitTotal'-'creditTotal') IS DISTINCT FROM (to_jsonb(NEW)-'debitTotal'-'creditTotal') OR NEW."debitTotal"<OLD."debitTotal" OR NEW."creditTotal"<OLD."creditTotal" THEN RAISE EXCEPTION 'Ledger totals are derived from posted entries'; END IF;
 END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER ledger_account_protection BEFORE INSERT OR UPDATE OR DELETE ON ledger_accounts FOR EACH ROW EXECUTE FUNCTION ledger_account_guard();
CREATE FUNCTION ledger_entry_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE j record;
BEGIN
 IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'Ledger entries are immutable'; END IF;
 SELECT state,currency INTO j FROM ledger_journals WHERE id=NEW."journalId" FOR UPDATE;
 IF NOT FOUND OR j.state<>'DRAFT' OR NOT EXISTS(SELECT 1 FROM ledger_accounts WHERE id=NEW."accountId" AND currency=j.currency) THEN RAISE EXCEPTION 'Entry requires draft journal and matching currency'; END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER ledger_entry_protection BEFORE INSERT OR UPDATE OR DELETE ON ledger_entries FOR EACH ROW EXECUTE FUNCTION ledger_entry_guard();
CREATE FUNCTION ledger_seal() RETURNS trigger LANGUAGE plpgsql AS $$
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
  OR EXISTS(SELECT 1 FROM ledger_entries e WHERE e."journalId"=NEW.id AND NOT EXISTS(SELECT 1 FROM ledger_entries old WHERE old."journalId"=original.id AND old."accountId"=e."accountId" AND old.amount=e.amount AND old.side<>e.side))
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
CREATE TRIGGER ledger_journal_seal BEFORE INSERT OR UPDATE OR DELETE ON ledger_journals FOR EACH ROW EXECUTE FUNCTION ledger_seal();
CREATE FUNCTION ledger_must_be_posted() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM ledger_journals WHERE id=NEW.id AND state='POSTED') THEN RAISE EXCEPTION 'Unposted ledger journal cannot commit'; END IF;
 RETURN NULL;
END; $$;
CREATE CONSTRAINT TRIGGER ledger_post_at_commit AFTER INSERT OR UPDATE ON ledger_journals DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION ledger_must_be_posted();
