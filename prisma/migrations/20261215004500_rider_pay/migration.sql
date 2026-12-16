-- Prisma may supply its own timestamp; use the inserting transaction identity instead.
CREATE OR REPLACE FUNCTION reconciliation_child_open() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM reconciliation_runs WHERE id=NEW."runId" AND xmin::text::bigint=(pg_current_xact_id()::text::bigint % 4294967296)) THEN RAISE EXCEPTION 'Report already sealed'; END IF;
 RETURN NEW;
END; $$;
CREATE TABLE rider_pay_rules(id TEXT PRIMARY KEY,currency TEXT NOT NULL CHECK(currency IN ('USD','CDF')),amount BIGINT NOT NULL CHECK(amount BETWEEN 1 AND 9000000000000000),current BOOLEAN NOT NULL DEFAULT true,"createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,"retiredAt" TIMESTAMP(3),"createdBy" TEXT NOT NULL,CHECK(current=("retiredAt" IS NULL)));
CREATE UNIQUE INDEX rider_pay_current ON rider_pay_rules(currency) WHERE current;
CREATE INDEX rider_pay_rules_currency_current_idx ON rider_pay_rules(currency,current);
CREATE FUNCTION rider_pay_rule_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Immutable rule'; END IF;
 IF NOT OLD.current OR NEW.current OR (to_jsonb(OLD)-'current'-'retiredAt')<>(to_jsonb(NEW)-'current'-'retiredAt') THEN RAISE EXCEPTION 'Immutable rule'; END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER rider_pay_rule_guard BEFORE UPDATE OR DELETE ON rider_pay_rules FOR EACH ROW EXECUTE FUNCTION rider_pay_rule_guard();
CREATE TABLE rider_earnings("missionId" TEXT PRIMARY KEY REFERENCES rider_missions(id),"riderId" TEXT NOT NULL REFERENCES users(id),"ruleId" TEXT NOT NULL REFERENCES rider_pay_rules(id),currency TEXT NOT NULL,amount BIGINT NOT NULL CHECK(amount>0),"journalId" TEXT NOT NULL UNIQUE REFERENCES ledger_journals(id),"earnedAt" TIMESTAMP(3) NOT NULL,"createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE INDEX rider_earnings_riderId_earnedAt_idx ON rider_earnings("riderId","earnedAt");
CREATE FUNCTION rider_earning_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM rider_missions m JOIN delivery_proofs p ON p."missionId"=m.id JOIN order_escrows e ON e."missionId"=m.id JOIN rider_pay_rules r ON r.id=NEW."ruleId" WHERE m.id=NEW."missionId" AND m."riderId"=NEW."riderId" AND m.status='DELIVERED' AND e.state='RELEASED' AND e.currency=NEW.currency AND r.currency=NEW.currency AND r.amount=NEW.amount AND r."createdAt"<=m."assignedAt" AND (r."retiredAt" IS NULL OR r."retiredAt">m."assignedAt") AND p."verifiedAt"=NEW."earnedAt" AND NOT EXISTS(SELECT 1 FROM mission_incidents i WHERE i."missionId"=m.id AND i."resolvedAt" IS NULL)) THEN RAISE EXCEPTION 'Ineligible rider earning'; END IF;
 IF NOT escrow_exact_journal(NEW."journalId",'RIDER_ACCRUAL',NEW."missionId",NEW.currency,jsonb_build_array(jsonb_build_array('RIDER_EXPENSE','PLATFORM','DEBIT',NEW.amount::text),jsonb_build_array('RIDER_PAYABLE',NEW."riderId",'CREDIT',NEW.amount::text))) THEN RAISE EXCEPTION 'Invalid rider journal'; END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER rider_earning_valid BEFORE INSERT ON rider_earnings FOR EACH ROW EXECUTE FUNCTION rider_earning_guard();
CREATE TRIGGER rider_earning_immutable BEFORE UPDATE OR DELETE ON rider_earnings FOR EACH ROW EXECUTE FUNCTION immutable_order_snapshot();
CREATE FUNCTION rider_earning_no_reverse() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM rider_earnings WHERE "journalId"=NEW."reversalOfId") THEN RAISE EXCEPTION 'Rider earning requires domain correction'; END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER rider_earning_no_reverse BEFORE INSERT ON ledger_journals FOR EACH ROW EXECUTE FUNCTION rider_earning_no_reverse();
