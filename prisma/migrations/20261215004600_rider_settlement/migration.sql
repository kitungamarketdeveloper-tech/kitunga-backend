CREATE TABLE rider_settlements(id TEXT PRIMARY KEY,"riderId" TEXT NOT NULL REFERENCES users(id),currency TEXT NOT NULL CHECK(currency IN ('USD','CDF')),amount BIGINT NOT NULL CHECK(amount BETWEEN 1 AND 9000000000000000),"requestId" TEXT NOT NULL UNIQUE,reference TEXT NOT NULL,method TEXT NOT NULL CHECK(method IN ('BANK','CASH')),"proofReference" TEXT NOT NULL,"paidAt" TIMESTAMP(3) NOT NULL,"recordedBy" TEXT NOT NULL,"journalId" TEXT NOT NULL UNIQUE REFERENCES ledger_journals(id),"createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,UNIQUE(method,reference));
CREATE INDEX rider_settlements_riderId_createdAt_idx ON rider_settlements("riderId","createdAt");
CREATE TABLE rider_settlement_lines("missionId" TEXT PRIMARY KEY REFERENCES rider_earnings("missionId"),"settlementId" TEXT NOT NULL REFERENCES rider_settlements(id));
CREATE INDEX rider_settlement_lines_settlementId_idx ON rider_settlement_lines("settlementId");
CREATE TRIGGER rider_settlement_immutable BEFORE UPDATE OR DELETE ON rider_settlements FOR EACH ROW EXECUTE FUNCTION immutable_order_snapshot();
CREATE TRIGGER rider_settlement_line_immutable BEFORE UPDATE OR DELETE ON rider_settlement_lines FOR EACH ROW EXECUTE FUNCTION immutable_order_snapshot();
CREATE FUNCTION rider_settlement_line_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM rider_settlements s JOIN rider_earnings e ON e."missionId"=NEW."missionId" WHERE s.id=NEW."settlementId" AND s."riderId"=e."riderId" AND s.currency=e.currency AND s."paidAt">=e."earnedAt" AND s.xmin::text::bigint=(pg_current_xact_id()::text::bigint % 4294967296) AND NOT EXISTS(SELECT 1 FROM mission_incidents i WHERE i."missionId"=e."missionId" AND i."resolvedAt" IS NULL)) THEN RAISE EXCEPTION 'Invalid settlement line'; END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER rider_settlement_line_guard BEFORE INSERT ON rider_settlement_lines FOR EACH ROW EXECUTE FUNCTION rider_settlement_line_guard();
CREATE FUNCTION rider_settlement_check() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF (SELECT COALESCE(sum(e.amount),0) FROM rider_settlement_lines l JOIN rider_earnings e ON e."missionId"=l."missionId" WHERE l."settlementId"=NEW.id)<>NEW.amount OR NOT escrow_exact_journal(NEW."journalId",'RIDER_SETTLEMENT',NEW.id,NEW.currency,jsonb_build_array(jsonb_build_array('RIDER_PAYABLE',NEW."riderId",'DEBIT',NEW.amount::text),jsonb_build_array('BANK_CASH','PLATFORM','CREDIT',NEW.amount::text))) THEN RAISE EXCEPTION 'Invalid settlement total or journal'; END IF;
 RETURN NULL;
END; $$;
CREATE CONSTRAINT TRIGGER rider_settlement_check AFTER INSERT ON rider_settlements DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION rider_settlement_check();
CREATE FUNCTION rider_settlement_no_reverse() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM rider_settlements WHERE "journalId"=NEW."reversalOfId") THEN RAISE EXCEPTION 'Settlement requires domain correction'; END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER rider_settlement_no_reverse BEFORE INSERT ON ledger_journals FOR EACH ROW EXECUTE FUNCTION rider_settlement_no_reverse();
