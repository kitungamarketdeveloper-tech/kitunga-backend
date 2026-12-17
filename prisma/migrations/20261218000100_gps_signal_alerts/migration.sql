BEGIN;
ALTER TABLE admin_alerts DROP CONSTRAINT admin_alerts_source_check;
ALTER TABLE admin_alerts ADD COLUMN "missionId" TEXT REFERENCES rider_missions(id) ON DELETE RESTRICT;
ALTER TABLE admin_alerts ADD CONSTRAINT admin_alerts_source_check
  CHECK (source IN ('INCIDENT','DISPUTE','RECONCILIATION','GPS_SIGNAL'));
ALTER TABLE admin_alerts ADD CONSTRAINT admin_alerts_gps_mission_check
  CHECK ((source = 'GPS_SIGNAL') = ("missionId" IS NOT NULL));
CREATE INDEX admin_alert_mission_idx ON admin_alerts ("missionId");
CREATE UNIQUE INDEX admin_alert_active_gps_mission_idx ON admin_alerts ("missionId")
  WHERE source='GPS_SIGNAL' AND status IN ('OPEN','ACKNOWLEDGED');
CREATE TABLE gps_signal_watch (
  "missionId" TEXT PRIMARY KEY REFERENCES rider_missions(id) ON DELETE RESTRICT,
  "firstSeenAt" TIMESTAMP(3) NOT NULL,
  "lastSeenAt" TIMESTAMP(3) NOT NULL,
  CHECK ("firstSeenAt" <= "lastSeenAt")
);
COMMIT;
