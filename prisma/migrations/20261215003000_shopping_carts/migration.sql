CREATE TABLE "shopping_carts" (
 "id" TEXT PRIMARY KEY, "customerId" TEXT NOT NULL REFERENCES "customer_profiles"("userId") ON DELETE CASCADE ON UPDATE CASCADE,
 "segment" TEXT NOT NULL CHECK ("segment" IN ('B2C','B2B')),
 "currency" TEXT NOT NULL CHECK ("currency" IN ('USD','CDF')),
 "revision" INTEGER NOT NULL DEFAULT 0 CHECK ("revision">=0),
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
 UNIQUE ("customerId","segment","currency")
);
CREATE TABLE "cart_lines" (
 "id" TEXT PRIMARY KEY, "cartId" TEXT NOT NULL REFERENCES "shopping_carts"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 "productId" TEXT NOT NULL REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "priceId" TEXT NOT NULL REFERENCES "price_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "saleUnit" TEXT NOT NULL, "stockPerSale" INTEGER NOT NULL CHECK ("stockPerSale" BETWEEN 1 AND 2000000000),
 "quantity" INTEGER NOT NULL CHECK ("quantity" BETWEEN 1 AND 2000000000),
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
 UNIQUE ("cartId","productId","saleUnit","stockPerSale")
);
CREATE INDEX "cart_lines_productId_idx" ON "cart_lines"("productId");
CREATE INDEX "cart_lines_priceId_idx" ON "cart_lines"("priceId");
CREATE FUNCTION check_cart_line_identity() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS (
  SELECT 1 FROM "shopping_carts" c JOIN "price_versions" v ON v."id"=NEW."priceId"
  WHERE c."id"=NEW."cartId" AND v."productId"=NEW."productId"
   AND v."segment"=c."segment" AND v."currency"=c."currency"
   AND v."saleUnit"=NEW."saleUnit" AND v."stockPerSale"=NEW."stockPerSale"
 ) THEN RAISE EXCEPTION 'Cart price identity mismatch'; END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER cart_line_identity BEFORE INSERT OR UPDATE ON "cart_lines" FOR EACH ROW EXECUTE FUNCTION check_cart_line_identity();
CREATE FUNCTION keep_cart_context() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW."customerId" IS DISTINCT FROM OLD."customerId" OR NEW."segment" IS DISTINCT FROM OLD."segment"
 OR NEW."currency" IS DISTINCT FROM OLD."currency" OR NEW."id" IS DISTINCT FROM OLD."id"
 THEN RAISE EXCEPTION 'Cart context is immutable'; END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER cart_context_immutable BEFORE UPDATE ON "shopping_carts" FOR EACH ROW EXECUTE FUNCTION keep_cart_context();
