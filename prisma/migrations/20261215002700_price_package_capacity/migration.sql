-- The capacity is part of the commercial identity; historical versions remain unchanged.
DROP INDEX "price_current_unique";
CREATE UNIQUE INDEX "price_current_package_unique" ON "price_versions"("productId","segment","currency","saleUnit","stockPerSale") WHERE "current";
