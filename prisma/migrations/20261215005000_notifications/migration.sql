CREATE TABLE notifications (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "recipientId" TEXT NOT NULL REFERENCES users(id),
  kind TEXT NOT NULL CHECK (kind IN (
    'PAYMENT_CONFIRMED','ORDER_RECEIVED','ORDER_READY','MISSION_ASSIGNED',
    'DELIVERY_STARTED','ORDER_DELIVERED','SUPPORT_REPLY','SUPPORT_RESOLVED'
  )),
  "resourceId" TEXT NOT NULL,
  revision INTEGER NOT NULL CHECK (revision > 0),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "readAt" TIMESTAMP(3),
  CONSTRAINT notification_source_key UNIQUE ("recipientId",kind,"resourceId",revision)
);
CREATE INDEX notification_inbox_idx ON notifications ("recipientId","createdAt",id);
CREATE INDEX notification_unread_idx ON notifications ("recipientId","readAt","createdAt",id);

-- Publish only a resource identifier. Never copy OTP, message text or payment details.
CREATE FUNCTION publish_kitunga_notification() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_TABLE_NAME = 'checkouts' THEN
    INSERT INTO notifications ("recipientId",kind,"resourceId",revision)
      VALUES (NEW."customerId",'PAYMENT_CONFIRMED',NEW.id,1)
      ON CONFLICT ON CONSTRAINT notification_source_key DO NOTHING;
    INSERT INTO notifications ("recipientId",kind,"resourceId",revision)
      SELECT "farmerId",'ORDER_RECEIVED',id,1 FROM farmer_orders WHERE "checkoutId" = NEW.id
      ON CONFLICT ON CONSTRAINT notification_source_key DO NOTHING;
  ELSIF TG_TABLE_NAME = 'support_events' THEN
    INSERT INTO notifications ("recipientId",kind,"resourceId",revision)
      SELECT "ownerId", CASE NEW.action WHEN 'RESOLVE' THEN 'SUPPORT_RESOLVED' ELSE 'SUPPORT_REPLY' END,
             id,NEW.version FROM support_tickets WHERE id = NEW."ticketId"
      ON CONFLICT ON CONSTRAINT notification_source_key DO NOTHING;
  ELSIF TG_TABLE_NAME = 'rider_missions' AND TG_OP = 'INSERT' THEN
    INSERT INTO notifications ("recipientId",kind,"resourceId",revision)
      VALUES (NEW."riderId",'MISSION_ASSIGNED',NEW.id,1)
      ON CONFLICT ON CONSTRAINT notification_source_key DO NOTHING;
  ELSE
    INSERT INTO notifications ("recipientId",kind,"resourceId",revision)
      SELECT c."customerId", CASE NEW.status WHEN 'READY' THEN 'ORDER_READY'
        WHEN 'DELIVERED' THEN 'ORDER_DELIVERED' ELSE 'DELIVERY_STARTED' END,
        o.id,NEW.revision
      FROM farmer_orders o JOIN checkouts c ON c.id = o."checkoutId"
      WHERE o.id = NEW."orderId"
      ON CONFLICT ON CONSTRAINT notification_source_key DO NOTHING;
  END IF;
  RETURN NEW;
END; $$;

CREATE TRIGGER notify_paid AFTER UPDATE OF status ON checkouts
  FOR EACH ROW WHEN (NEW.status = 'PAID_ESCROW' AND NEW.status IS DISTINCT FROM OLD.status)
  EXECUTE FUNCTION publish_kitunga_notification();
CREATE TRIGGER notify_support AFTER INSERT ON support_events
  FOR EACH ROW WHEN (NEW.staff AND NEW.action IN ('REPLY','RESOLVE'))
  EXECUTE FUNCTION publish_kitunga_notification();
CREATE TRIGGER notify_assignment AFTER INSERT ON rider_missions
  FOR EACH ROW WHEN (NEW.status = 'ASSIGNED') EXECUTE FUNCTION publish_kitunga_notification();
CREATE TRIGGER notify_ready AFTER UPDATE OF status ON order_preparations
  FOR EACH ROW WHEN (NEW.status = 'READY' AND NEW.status IS DISTINCT FROM OLD.status)
  EXECUTE FUNCTION publish_kitunga_notification();
CREATE TRIGGER notify_delivery AFTER UPDATE OF status ON rider_missions
  FOR EACH ROW WHEN (NEW.status IN ('IN_TRANSIT','DELIVERED') AND NEW.status IS DISTINCT FROM OLD.status)
  EXECUTE FUNCTION publish_kitunga_notification();
