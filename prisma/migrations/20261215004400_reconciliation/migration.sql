CREATE TABLE reconciliation_runs(
 id TEXT PRIMARY KEY,provider TEXT NOT NULL CHECK(provider IN ('mock','cinetpay','flexpaie')),currency TEXT NOT NULL CHECK(currency IN ('USD','CDF')),
 "periodStart" TIMESTAMP(3) NOT NULL,"periodEnd" TIMESTAMP(3) NOT NULL,complete BOOLEAN NOT NULL,
 "sourceReference" TEXT NOT NULL CHECK(char_length("sourceReference") BETWEEN 1 AND 128),
 "payloadHash" TEXT NOT NULL CHECK("payloadHash" ~ '^[0-9a-f]{64}$'),"createdBy" TEXT NOT NULL,"createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 summary JSONB NOT NULL CHECK(jsonb_typeof(summary)='object'),UNIQUE(provider,currency,"sourceReference"),
 CHECK("periodEnd">"periodStart" AND "periodEnd"-"periodStart"<=INTERVAL '31 days')
);
CREATE INDEX "reconciliation_runs_createdAt_idx" ON reconciliation_runs("createdAt");
CREATE TABLE reconciliation_lines(
 id TEXT PRIMARY KEY,"runId" TEXT NOT NULL REFERENCES reconciliation_runs(id) ON DELETE RESTRICT ON UPDATE CASCADE,
 direction TEXT NOT NULL CHECK(direction IN ('IN','OUT')),"providerReference" TEXT NOT NULL CHECK(char_length("providerReference") BETWEEN 1 AND 128),
 "merchantId" TEXT,amount BIGINT NOT NULL CHECK(amount BETWEEN 1 AND 9000000000000000),"occurredAt" TIMESTAMP(3) NOT NULL,
 UNIQUE("runId",direction,"providerReference")
);
CREATE TABLE reconciliation_findings(
 id TEXT PRIMARY KEY,"runId" TEXT NOT NULL REFERENCES reconciliation_runs(id) ON DELETE RESTRICT ON UPDATE CASCADE,
 code TEXT NOT NULL CHECK(code IN ('UNKNOWN_REFERENCE','MERCHANT_MISMATCH','AMOUNT_MISMATCH','CURRENCY_MISMATCH','STATUS_MISMATCH','LEDGER_MISMATCH','MISSING_FROM_STATEMENT','OUTSIDE_PERIOD')),
 direction TEXT NOT NULL CHECK(direction IN ('IN','OUT')),"subjectKey" TEXT NOT NULL,evidence JSONB NOT NULL CHECK(jsonb_typeof(evidence)='object'),
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,UNIQUE("runId",code,direction,"subjectKey")
);
CREATE INDEX "reconciliation_findings_createdAt_idx" ON reconciliation_findings("createdAt");
CREATE TABLE reconciliation_reviews(
 "findingId" TEXT PRIMARY KEY REFERENCES reconciliation_findings(id) ON DELETE RESTRICT ON UPDATE CASCADE,
 "actorId" TEXT NOT NULL,note TEXT NOT NULL CHECK(char_length(btrim(note)) BETWEEN 5 AND 500),"createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE reconciliation_poll_claims(
 direction TEXT NOT NULL CHECK(direction IN ('IN','OUT')),"subjectId" TEXT NOT NULL,"checkedAt" TIMESTAMP(3) NOT NULL,PRIMARY KEY(direction,"subjectId")
);
CREATE TRIGGER reconciliation_run_immutable BEFORE UPDATE OR DELETE ON reconciliation_runs FOR EACH ROW EXECUTE FUNCTION immutable_order_snapshot();
CREATE TRIGGER reconciliation_line_immutable BEFORE UPDATE OR DELETE ON reconciliation_lines FOR EACH ROW EXECUTE FUNCTION immutable_order_snapshot();
CREATE TRIGGER reconciliation_finding_immutable BEFORE UPDATE OR DELETE ON reconciliation_findings FOR EACH ROW EXECUTE FUNCTION immutable_order_snapshot();
CREATE TRIGGER reconciliation_review_immutable BEFORE UPDATE OR DELETE ON reconciliation_reviews FOR EACH ROW EXECUTE FUNCTION immutable_order_snapshot();
-- A period contains only independently successful movement rows, not fees or bank settlement lines.
CREATE FUNCTION reconciliation_line_period() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM reconciliation_runs WHERE id=NEW."runId" AND NEW."occurredAt">="periodStart" AND NEW."occurredAt"<"periodEnd") THEN RAISE EXCEPTION 'Statement movement outside period'; END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER reconciliation_line_valid BEFORE INSERT ON reconciliation_lines FOR EACH ROW EXECUTE FUNCTION reconciliation_line_period();

-- Verify the stored report summary at transaction commit. Once the run has
-- committed, no additional lines/findings may be appended in later transactions.
CREATE FUNCTION reconciliation_child_open() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM reconciliation_runs WHERE id=NEW."runId" AND "createdAt"=(CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::timestamp(3)) THEN RAISE EXCEPTION 'Report already sealed'; END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER reconciliation_line_sealed BEFORE INSERT ON reconciliation_lines FOR EACH ROW EXECUTE FUNCTION reconciliation_child_open();
CREATE TRIGGER reconciliation_finding_sealed BEFORE INSERT ON reconciliation_findings FOR EACH ROW EXECUTE FUNCTION reconciliation_child_open();
CREATE FUNCTION reconciliation_run_consistency() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE lines_count bigint; findings_count bigint; total_in numeric; total_out numeric;
BEGIN
 SELECT count(*),COALESCE(sum(amount) FILTER(WHERE direction='IN'),0),COALESCE(sum(amount) FILTER(WHERE direction='OUT'),0) INTO lines_count,total_in,total_out FROM reconciliation_lines WHERE "runId"=NEW.id;
 SELECT count(*) INTO findings_count FROM reconciliation_findings WHERE "runId"=NEW.id;
 IF (NEW.summary->>'statementCount') IS DISTINCT FROM lines_count::text OR (NEW.summary->>'findingCount') IS DISTINCT FROM findings_count::text
 OR (NEW.summary->>'statementIn') IS DISTINCT FROM total_in::text OR (NEW.summary->>'statementOut') IS DISTINCT FROM total_out::text THEN RAISE EXCEPTION 'Report summary mismatch'; END IF;
 RETURN NULL;
END; $$;
CREATE CONSTRAINT TRIGGER reconciliation_run_complete AFTER INSERT ON reconciliation_runs DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION reconciliation_run_consistency();
