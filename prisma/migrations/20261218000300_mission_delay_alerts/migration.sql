BEGIN;
ALTER TABLE admin_alerts DROP CONSTRAINT admin_alerts_source_check;
ALTER TABLE admin_alerts DROP CONSTRAINT admin_alerts_gps_mission_check;
ALTER TABLE admin_alerts ADD COLUMN "deadlineAt" TIMESTAMP(3);
ALTER TABLE admin_alerts ADD CONSTRAINT admin_alerts_source_check
  CHECK (source IN ('INCIDENT','DISPUTE','RECONCILIATION','GPS_SIGNAL','GPS_STATIONARY','PICKUP_DELAY','DELIVERY_DELAY'));
ALTER TABLE admin_alerts ADD CONSTRAINT admin_alerts_gps_mission_check
  CHECK ((source IN ('GPS_SIGNAL','GPS_STATIONARY','PICKUP_DELAY','DELIVERY_DELAY')) = ("missionId" IS NOT NULL));
ALTER TABLE admin_alerts ADD CONSTRAINT admin_alerts_delay_deadline_check
  CHECK ((source IN ('PICKUP_DELAY','DELIVERY_DELAY')) = ("deadlineAt" IS NOT NULL)
    AND ("deadlineAt" IS NULL OR "deadlineAt" <= "createdAt"));
COMMIT;
