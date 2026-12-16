BEGIN;
CREATE TABLE admin_alerts (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  source TEXT NOT NULL CHECK (source IN ('INCIDENT','DISPUTE','RECONCILIATION')),
  "sourceId" TEXT NOT NULL,
  priority INTEGER NOT NULL CHECK (priority IN (1,2)),
  status TEXT NOT NULL DEFAULT 'OPEN',
  "createdAt" TIMESTAMP(3) NOT NULL,
  "acknowledgedAt" TIMESTAMP(3),
  "acknowledgedBy" TEXT REFERENCES users(id),
  "closedAt" TIMESTAMP(3),
  CONSTRAINT admin_alert_source_key UNIQUE (source,"sourceId"),
  CHECK (("acknowledgedAt" IS NULL) = ("acknowledgedBy" IS NULL)),
  CHECK ((status = 'OPEN' AND "acknowledgedAt" IS NULL AND "closedAt" IS NULL)
      OR (status = 'ACKNOWLEDGED' AND "acknowledgedAt" IS NOT NULL AND "closedAt" IS NULL)
      OR (status = 'CLOSED' AND "closedAt" IS NOT NULL))
);
CREATE INDEX admin_alert_queue_idx ON admin_alerts (source,status,priority,"createdAt",id);

CREATE FUNCTION publish_admin_alert() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  level_value INTEGER := 2;
BEGIN
  IF TG_ARGV[0] = 'INCIDENT' THEN
    IF NEW.kind = 'OTP_LOCKED' THEN level_value := 1; END IF;
  ELSIF TG_ARGV[0] = 'DISPUTE' THEN
    level_value := 1;
  END IF;
  INSERT INTO admin_alerts (source,"sourceId",priority,"createdAt")
    VALUES (TG_ARGV[0],NEW.id,level_value,NEW."createdAt")
    ON CONFLICT (source,"sourceId") DO NOTHING;
  RETURN NEW;
END; $$;

CREATE FUNCTION close_admin_alert() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  target_id TEXT;
  closed_time TIMESTAMP(3);
BEGIN
  IF TG_ARGV[0] = 'RECONCILIATION' THEN
    target_id := NEW."findingId";
    closed_time := NEW."createdAt";
  ELSIF TG_ARGV[0] = 'INCIDENT' THEN
    target_id := NEW.id;
    closed_time := NEW."resolvedAt";
  ELSE
    target_id := NEW.id;
    closed_time := NEW."closedAt";
  END IF;
  UPDATE admin_alerts SET status='CLOSED', "closedAt"=closed_time
    WHERE source=TG_ARGV[0] AND "sourceId"=target_id AND status <> 'CLOSED';
  RETURN NEW;
END; $$;

CREATE TRIGGER alert_incident AFTER INSERT ON mission_incidents
  FOR EACH ROW WHEN (NEW."resolvedAt" IS NULL) EXECUTE FUNCTION publish_admin_alert('INCIDENT');
CREATE TRIGGER alert_incident_close AFTER UPDATE OF "resolvedAt" ON mission_incidents
  FOR EACH ROW WHEN (NEW."resolvedAt" IS NOT NULL) EXECUTE FUNCTION close_admin_alert('INCIDENT');
CREATE TRIGGER alert_dispute AFTER INSERT ON dispute_cases
  FOR EACH ROW WHEN (NEW.status='OPEN') EXECUTE FUNCTION publish_admin_alert('DISPUTE');
CREATE TRIGGER alert_dispute_close AFTER UPDATE OF "closedAt" ON dispute_cases
  FOR EACH ROW WHEN (NEW."closedAt" IS NOT NULL) EXECUTE FUNCTION close_admin_alert('DISPUTE');
CREATE TRIGGER alert_finding AFTER INSERT ON reconciliation_findings
  FOR EACH ROW EXECUTE FUNCTION publish_admin_alert('RECONCILIATION');
CREATE TRIGGER alert_finding_close AFTER INSERT ON reconciliation_reviews
  FOR EACH ROW EXECUTE FUNCTION close_admin_alert('RECONCILIATION');

-- Include existing unresolved work without copying evidence or personal data.
INSERT INTO admin_alerts (source,"sourceId",priority,"createdAt")
  SELECT 'INCIDENT',id,CASE WHEN kind='OTP_LOCKED' THEN 1 ELSE 2 END,"createdAt"
    FROM mission_incidents WHERE "resolvedAt" IS NULL
  UNION ALL SELECT 'DISPUTE',id,1,"createdAt" FROM dispute_cases WHERE status='OPEN'
  UNION ALL SELECT 'RECONCILIATION',f.id,2,f."createdAt" FROM reconciliation_findings f
    WHERE NOT EXISTS (SELECT 1 FROM reconciliation_reviews r WHERE r."findingId"=f.id)
  ON CONFLICT (source,"sourceId") DO NOTHING;
COMMIT;
