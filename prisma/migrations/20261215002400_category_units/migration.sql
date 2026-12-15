ALTER TABLE "categories" ADD COLUMN "position" INTEGER NOT NULL DEFAULT 0,
 ADD COLUMN "description" TEXT,
 ADD COLUMN "allowedUnits" TEXT[] NOT NULL DEFAULT ARRAY['KG','BOTTE','PLATEAU','CAISSE','SAC','CASIER','PIECE','CAGEOT']::TEXT[];
ALTER TABLE "categories" ADD CONSTRAINT "categories_position_check" CHECK ("position" BETWEEN 0 AND 10000);
ALTER TABLE "categories" ADD CONSTRAINT "categories_units_check" CHECK (
 cardinality("allowedUnits") BETWEEN 1 AND 8 AND
 array_position("allowedUnits",NULL) IS NULL AND
 "allowedUnits" <@ ARRAY['KG','BOTTE','PLATEAU','CAISSE','SAC','CASIER','PIECE','CAGEOT']::TEXT[]
);
CREATE INDEX "categories_parentId_position_idx" ON "categories"("parentId","position");
ALTER TABLE "products" DROP CONSTRAINT "products_unit_check";
ALTER TABLE "products" ADD CONSTRAINT "products_unit_check" CHECK ("unit" IN ('KG','BOTTE','PLATEAU','CAISSE','SAC','CASIER','PIECE','CAGEOT'));
-- Provisional category defaults. Preserve every existing product unit and current price unit.
UPDATE "categories" SET "position"=CASE "code" WHEN 'LEGUMES' THEN 10 WHEN 'FRUITS' THEN 20 WHEN 'TUBERCULES' THEN 30 WHEN 'POISSON' THEN 40 WHEN 'VIANDE' THEN 50 WHEN 'OEUFS' THEN 60 WHEN 'EPICES' THEN 70 WHEN 'AUTRES' THEN 80 ELSE 100 END,
 "allowedUnits"=CASE "code"
 WHEN 'LEGUMES' THEN ARRAY['KG','BOTTE','CAISSE','SAC','CAGEOT','PIECE']
 WHEN 'FRUITS' THEN ARRAY['KG','PIECE','CAISSE','SAC','CAGEOT']
 WHEN 'TUBERCULES' THEN ARRAY['KG','PIECE','SAC','CAISSE','CAGEOT']
 WHEN 'POISSON' THEN ARRAY['KG','PIECE','CAISSE','CASIER']
 WHEN 'VIANDE' THEN ARRAY['KG','PIECE','CAISSE']
 WHEN 'OEUFS' THEN ARRAY['PIECE','PLATEAU','CAISSE','CASIER']
 WHEN 'EPICES' THEN ARRAY['KG','BOTTE','SAC','PIECE','CAISSE']
 ELSE "allowedUnits" END;
UPDATE "categories" c SET "allowedUnits"=ARRAY(
 SELECT DISTINCT unit FROM (
 SELECT unnest(c."allowedUnits") AS unit
 UNION ALL SELECT p."unit" FROM "products" p WHERE p."categoryId"=c."id"
 UNION ALL SELECT v."saleUnit" FROM "price_versions" v JOIN "products" p ON p."id"=v."productId" WHERE p."categoryId"=c."id" AND v."current"
 ) u ORDER BY unit
);
