CREATE TABLE support_tickets (
  id TEXT PRIMARY KEY,
  "ownerId" TEXT NOT NULL REFERENCES users(id),
  category TEXT NOT NULL CHECK (category IN ('ACCOUNT','ORDER','PAYMENT','DELIVERY','OTHER')),
  subject TEXT NOT NULL CHECK (char_length(trim(subject)) BETWEEN 3 AND 150),
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','WAITING_USER','RESOLVED','CLOSED')),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE INDEX support_owner_idx ON support_tickets ("ownerId","updatedAt",id);
CREATE INDEX support_queue_idx ON support_tickets (status,"updatedAt",id);

CREATE TABLE support_events (
  "ticketId" TEXT NOT NULL REFERENCES support_tickets(id) ON DELETE RESTRICT,
  version INTEGER NOT NULL CHECK (version > 0),
  "actorId" TEXT NOT NULL REFERENCES users(id),
  staff BOOLEAN NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('OPEN','REPLY','RESOLVE','REOPEN','CLOSE')),
  body TEXT NOT NULL CHECK (char_length(trim(body)) BETWEEN 1 AND 4000),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("ticketId",version)
);
CREATE TRIGGER support_event_immutable BEFORE UPDATE OR DELETE ON support_events
FOR EACH ROW EXECUTE FUNCTION immutable_order_snapshot();
