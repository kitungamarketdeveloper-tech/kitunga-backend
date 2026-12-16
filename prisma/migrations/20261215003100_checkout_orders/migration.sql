CREATE SEQUENCE "kitunga_checkout_reference_seq" AS BIGINT;
CREATE SEQUENCE "kitunga_order_reference_seq" AS BIGINT;
CREATE TABLE "checkouts" (
 "id" TEXT PRIMARY KEY, "reference" TEXT NOT NULL UNIQUE,
 "customerId" TEXT NOT NULL REFERENCES "customer_profiles"("userId") ON DELETE RESTRICT ON UPDATE CASCADE,
 "cartId" TEXT NOT NULL REFERENCES "shopping_carts"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "cartRevision" INTEGER NOT NULL CHECK ("cartRevision">=0), "requestId" TEXT NOT NULL,
 "segment" TEXT NOT NULL CHECK ("segment" IN ('B2C','B2B')), "currency" TEXT NOT NULL CHECK ("currency" IN ('USD','CDF')),
 "addressId" TEXT NOT NULL, "deliverySnapshot" JSONB NOT NULL,
 "subtotal" BIGINT NOT NULL CHECK ("subtotal" BETWEEN 1 AND 9000000000000000),
 "deliveryFee" BIGINT, "totalAmount" BIGINT,
 "status" TEXT NOT NULL DEFAULT 'AWAITING_DELIVERY_QUOTE' CHECK ("status" IN ('AWAITING_DELIVERY_QUOTE','CANCELLED','EXPIRED')),
 "expiresAt" TIMESTAMP(3) NOT NULL, "closedAt" TIMESTAMP(3), "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE ("customerId","requestId"),
 CHECK (("status"='AWAITING_DELIVERY_QUOTE')=("closedAt" IS NULL)),
 CHECK ("deliveryFee" IS NULL AND "totalAmount" IS NULL)
);
CREATE UNIQUE INDEX "checkouts_one_open_customer" ON "checkouts"("customerId") WHERE "status"='AWAITING_DELIVERY_QUOTE';
CREATE INDEX "checkouts_customerId_createdAt_idx" ON "checkouts"("customerId","createdAt");
CREATE INDEX "checkouts_status_expiresAt_idx" ON "checkouts"("status","expiresAt");
CREATE TABLE "farmer_orders" (
 "id" TEXT PRIMARY KEY, "reference" TEXT NOT NULL UNIQUE,
 "checkoutId" TEXT NOT NULL REFERENCES "checkouts"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "farmerId" TEXT NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "pickupSnapshot" JSONB NOT NULL, "subtotal" BIGINT NOT NULL CHECK ("subtotal" BETWEEN 1 AND 9000000000000000),
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE ("checkoutId","farmerId")
);
CREATE INDEX "farmer_orders_farmerId_createdAt_idx" ON "farmer_orders"("farmerId","createdAt");
CREATE TABLE "order_lines" (
 "id" TEXT PRIMARY KEY, "orderId" TEXT NOT NULL REFERENCES "farmer_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "productId" TEXT NOT NULL REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "priceId" TEXT NOT NULL REFERENCES "price_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "productSnapshot" JSONB NOT NULL, "saleUnit" TEXT NOT NULL,"stockUnit" TEXT NOT NULL,
 "stockPerSale" INTEGER NOT NULL CHECK ("stockPerSale" BETWEEN 1 AND 2000000000),
 "quantity" INTEGER NOT NULL CHECK ("quantity" BETWEEN 1 AND 2000000000),
 "stockQuantity" INTEGER NOT NULL CHECK ("stockQuantity" BETWEEN 1 AND 2000000000),
 "tierMinQuantity" INTEGER NOT NULL CHECK ("tierMinQuantity" BETWEEN 1 AND "quantity"),
 "unitAmount" BIGINT NOT NULL CHECK ("unitAmount" BETWEEN 1 AND 9000000000000000),
 "totalAmount" BIGINT NOT NULL CHECK ("totalAmount" BETWEEN 1 AND 9000000000000000),
 UNIQUE ("orderId","priceId"),
 CHECK ("quantity"::bigint*"stockPerSale"="stockQuantity"),
 CHECK ("quantity"::numeric*"unitAmount"="totalAmount")
);
CREATE INDEX "order_lines_productId_idx" ON "order_lines"("productId");
CREATE INDEX "order_lines_priceId_idx" ON "order_lines"("priceId");
CREATE TABLE "checkout_holds" (
 "checkoutId" TEXT NOT NULL REFERENCES "checkouts"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "reservationId" TEXT NOT NULL UNIQUE REFERENCES "stock_reservations"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 PRIMARY KEY ("checkoutId","reservationId")
);
CREATE FUNCTION immutable_order_snapshot() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Order snapshots are immutable'; END; $$;
CREATE TRIGGER farmer_order_immutable BEFORE UPDATE OR DELETE ON "farmer_orders" FOR EACH ROW EXECUTE FUNCTION immutable_order_snapshot();
CREATE TRIGGER order_line_immutable BEFORE UPDATE OR DELETE ON "order_lines" FOR EACH ROW EXECUTE FUNCTION immutable_order_snapshot();
CREATE TRIGGER checkout_hold_immutable BEFORE UPDATE OR DELETE ON "checkout_holds" FOR EACH ROW EXECUTE FUNCTION immutable_order_snapshot();
CREATE FUNCTION checkout_close_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Checkout history is immutable'; END IF;
 IF OLD."status"<>'AWAITING_DELIVERY_QUOTE' OR NEW."status" NOT IN ('CANCELLED','EXPIRED') OR NEW."closedAt" IS NULL
 OR (to_jsonb(OLD)-'status'-'closedAt') IS DISTINCT FROM (to_jsonb(NEW)-'status'-'closedAt')
 THEN RAISE EXCEPTION 'Invalid checkout transition'; END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER checkout_transition BEFORE UPDATE OR DELETE ON "checkouts" FOR EACH ROW EXECUTE FUNCTION checkout_close_only();
