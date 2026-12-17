BEGIN;
ALTER TABLE admin_alerts DROP CONSTRAINT admin_alerts_source_check;
ALTER TABLE admin_alerts DROP CONSTRAINT admin_alerts_gps_mission_check;
ALTER TABLE admin_alerts ADD CONSTRAINT admin_alerts_source_check
  CHECK (source IN ('INCIDENT','DISPUTE','RECONCILIATION','GPS_SIGNAL','GPS_STATIONARY'));
ALTER TABLE admin_alerts ADD CONSTRAINT admin_alerts_gps_mission_check
  CHECK ((source IN ('GPS_SIGNAL','GPS_STATIONARY')) = ("missionId" IS NOT NULL));
CREATE UNIQUE INDEX admin_alert_active_stationary_mission_idx ON admin_alerts ("missionId")
  WHERE source='GPS_STATIONARY' AND status IN ('OPEN','ACKNOWLEDGED');
COMMIT;
