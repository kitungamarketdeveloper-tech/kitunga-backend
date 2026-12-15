CREATE FUNCTION valid_price_tiers(tiers JSONB) RETURNS BOOLEAN LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE t JSONB; prev_qty NUMERIC := 0; prev_amount NUMERIC := 9000000000000001; qty NUMERIC; amount NUMERIC;
BEGIN
 IF jsonb_typeof(tiers) IS DISTINCT FROM 'array' THEN RETURN FALSE; END IF;
 IF jsonb_array_length(tiers) NOT BETWEEN 1 AND 20 THEN RETURN FALSE; END IF;
 FOR t IN SELECT value FROM jsonb_array_elements(tiers) LOOP
  IF jsonb_typeof(t->'minQuantity') IS DISTINCT FROM 'number' OR jsonb_typeof(t->'unitAmount') IS DISTINCT FROM 'number' THEN RETURN FALSE; END IF;
  qty := (t->>'minQuantity')::numeric; amount := (t->>'unitAmount')::numeric;
  IF qty <> trunc(qty) OR qty <= prev_qty OR qty > 2000000000 OR amount <> trunc(amount) OR amount <= 0 OR amount > 9000000000000000 OR amount > prev_amount THEN RETURN FALSE; END IF;
  prev_qty := qty; prev_amount := amount;
 END LOOP;
 RETURN TRUE;
END; $$;
CREATE TABLE "price_versions" (
 "id" TEXT PRIMARY KEY, "productId" TEXT NOT NULL REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "segment" TEXT NOT NULL CHECK ("segment" IN ('B2C','B2B')),
 "currency" TEXT NOT NULL CHECK ("currency" IN ('USD','CDF')),
 "saleUnit" TEXT NOT NULL, "stockUnit" TEXT NOT NULL,
 "stockPerSale" INTEGER NOT NULL CHECK ("stockPerSale" BETWEEN 1 AND 2000000000),
 "tiers" JSONB NOT NULL CHECK (valid_price_tiers("tiers")),
 "current" BOOLEAN NOT NULL DEFAULT true, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "retiredAt" TIMESTAMP(3), CHECK ("current" = ("retiredAt" IS NULL))
);
CREATE UNIQUE INDEX price_current_unique ON "price_versions"("productId","segment","currency","saleUnit") WHERE "current";
CREATE INDEX "price_versions_productId_createdAt_idx" ON "price_versions"("productId","createdAt");
CREATE FUNCTION protect_price_history() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'Price history cannot be deleted'; END IF;
 IF NOT OLD."current" OR NEW."current" OR NEW."retiredAt" IS NULL OR (to_jsonb(NEW) - 'current' - 'retiredAt') IS DISTINCT FROM (to_jsonb(OLD) - 'current' - 'retiredAt') THEN RAISE EXCEPTION 'Only retirement is permitted'; END IF;
 RETURN NEW; END; $$;
CREATE TRIGGER price_history_immutable BEFORE UPDATE OR DELETE ON "price_versions" FOR EACH ROW EXECUTE FUNCTION protect_price_history();
CREATE TABLE "business_pricing_approvals" (
 "customerId" TEXT PRIMARY KEY REFERENCES "customer_profiles"("userId") ON DELETE RESTRICT ON UPDATE CASCADE,
 "businessName" TEXT NOT NULL, "businessType" TEXT NOT NULL, "approved" BOOLEAN NOT NULL, "updatedAt" TIMESTAMP(3) NOT NULL
);
