BEGIN;
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT c.conname
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    WHERE t.relname = 'admin_identities' AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) LIKE '%totpEncrypted%'
  LOOP
    EXECUTE format('ALTER TABLE admin_identities DROP CONSTRAINT %I', r.conname);
  END LOOP;
END $$;
ALTER TABLE admin_identities ADD CONSTRAINT admin_identities_activation_check
  CHECK (("totpEncrypted" IS NULL) = ("lastTotpStep" IS NULL)
    AND (("activatedAt" IS NULL AND "totpEncrypted" IS NULL) OR "activatedAt" IS NOT NULL));

DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT c.conname
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    WHERE t.relname = 'admin_challenges' AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) LIKE '%ACTIVATION%'
  LOOP
    EXECUTE format('ALTER TABLE admin_challenges DROP CONSTRAINT %I', r.conname);
  END LOOP;
END $$;
ALTER TABLE admin_challenges ADD CONSTRAINT admin_challenges_purpose_check
  CHECK ("purpose" IN ('ACTIVATION','RECOVERY','LOGIN','MFA_RESET'));

CREATE TABLE "admin_recovery_codes" (
 "id" TEXT NOT NULL,
 "userId" TEXT NOT NULL,
 "codeHash" TEXT NOT NULL,
 "usedAt" TIMESTAMP(3),
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "admin_recovery_codes_pkey" PRIMARY KEY ("id"),
 CONSTRAINT "admin_recovery_codes_hash_hex" CHECK ("codeHash" ~ '^[0-9a-f]{64}$'),
 CONSTRAINT "admin_recovery_codes_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 CONSTRAINT "admin_recovery_codes_identity_fkey" FOREIGN KEY ("userId") REFERENCES "admin_identities"("userId") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "admin_recovery_codes_userId_idx" ON "admin_recovery_codes"("userId");
COMMIT;
