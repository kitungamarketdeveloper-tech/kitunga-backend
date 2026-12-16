BEGIN;
ALTER TABLE access_audit ADD COLUMN "actorRole" TEXT;
CREATE INDEX audit_timeline_idx ON access_audit ("createdAt",id);
CREATE INDEX audit_actor_idx ON access_audit ("actorId","createdAt");
CREATE INDEX audit_action_idx ON access_audit (action,"createdAt");

-- Snapshot the role at insertion. Older events keep NULL rather than today's role.
CREATE FUNCTION kitunga_audit_actor() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW."actorRole" := CASE WHEN NEW."actorId" = 'SYSTEM' THEN 'SYSTEM'
    ELSE (SELECT role FROM users WHERE id = NEW."actorId") END;
  RETURN NEW;
END; $$;
CREATE TRIGGER kitunga_audit_actor BEFORE INSERT ON access_audit
  FOR EACH ROW EXECUTE FUNCTION kitunga_audit_actor();

CREATE FUNCTION kitunga_audit_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Audit history is append-only';
END; $$;
CREATE TRIGGER kitunga_audit_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON access_audit
  FOR EACH STATEMENT EXECUTE FUNCTION kitunga_audit_immutable();

CREATE FUNCTION kitunga_audit_category(event_action TEXT, payload JSONB)
RETURNS TEXT LANGUAGE SQL IMMUTABLE AS $$
  SELECT CASE
    WHEN payload->>'decision' = 'APPROVED' OR event_action LIKE '%_APPROVED' THEN 'APPROVAL'
    WHEN payload->>'decision' = 'CHANGES_REQUESTED' OR event_action LIKE '%_CHANGES_REQUESTED' THEN 'REQUEST'
    WHEN payload->>'decision' = 'REJECTED' OR event_action LIKE '%_REJECTED' THEN 'REJECTION'
    WHEN event_action = 'USER_STATUS' AND payload->>'after' = 'false' THEN 'SUSPENSION'
    WHEN event_action IN ('USER_ROLE','USER_PERMISSIONS','REGISTER_PREFERENCES_UPDATED')
      OR event_action LIKE '%_RULE_%' THEN 'SETTINGS'
    ELSE 'OTHER' END;
$$;
CREATE FUNCTION kitunga_support_audit() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO access_audit (id,"actorId","targetId",action,details)
    VALUES (gen_random_uuid()::text,NEW."actorId",NEW."ticketId",'SUPPORT_' || NEW.action,
      jsonb_build_object('version', NEW.version));
  RETURN NEW;
END; $$;
CREATE TRIGGER kitunga_support_audit AFTER INSERT ON support_events
  FOR EACH ROW WHEN (NEW.staff) EXECUTE FUNCTION kitunga_support_audit();
COMMIT;
