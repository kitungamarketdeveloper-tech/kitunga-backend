ALTER TABLE "users" ADD COLUMN "superAdmin" BOOLEAN NOT NULL DEFAULT false, ADD COLUMN "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE "users" ADD CONSTRAINT "users_role_check" CHECK ("role" IN ('CUSTOMER','FARMER','RIDER','ADMIN'));
ALTER TABLE "users" ADD CONSTRAINT "users_super_admin_check" CHECK (NOT "superAdmin" OR ("role" = 'ADMIN' AND "active"));
CREATE TABLE "user_permissions" ("userId" TEXT NOT NULL REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE, "permission" TEXT NOT NULL, PRIMARY KEY ("userId", "permission"));
CREATE TABLE "access_audit" ("id" TEXT PRIMARY KEY, "actorId" TEXT NOT NULL, "targetId" TEXT NOT NULL, "action" TEXT NOT NULL, "details" JSONB NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE INDEX "access_audit_targetId_createdAt_idx" ON "access_audit"("targetId", "createdAt");
CREATE FUNCTION prevent_access_audit_mutation() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Access audit is append-only'; END; $$;
CREATE TRIGGER access_audit_immutable BEFORE UPDATE OR DELETE ON "access_audit" FOR EACH ROW EXECUTE FUNCTION prevent_access_audit_mutation();
