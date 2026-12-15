CREATE TABLE "customer_favorites" (
 "customerId" TEXT NOT NULL REFERENCES "customer_profiles"("userId") ON DELETE CASCADE ON UPDATE CASCADE,
 "productId" TEXT NOT NULL REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY ("customerId","productId")
);
CREATE INDEX "customer_favorites_customerId_createdAt_productId_idx" ON "customer_favorites"("customerId","createdAt","productId");
CREATE INDEX "customer_favorites_productId_idx" ON "customer_favorites"("productId");
