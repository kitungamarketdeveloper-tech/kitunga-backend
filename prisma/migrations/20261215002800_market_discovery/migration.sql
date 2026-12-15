ALTER TABLE "products" ADD COLUMN "featuredRank" INTEGER CHECK ("featuredRank" BETWEEN 0 AND 10000);
CREATE INDEX "products_featured_rank_idx" ON "products"("featuredRank","id") WHERE "featuredRank" IS NOT NULL AND "active" AND NOT "blocked";
CREATE EXTENSION IF NOT EXISTS pg_trgm;
-- French/Latin accents and common ligatures; no global language/locale assumption.
CREATE FUNCTION market_normalize(value text) RETURNS text LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
 SELECT replace(replace(translate(lower(value),'àáâãäåçèéêëìíîïñòóôõöùúûüýÿ','aaaaaaceeeeiiiinooooouuuuyy'),'œ','oe'),'æ','ae')
$$;
CREATE INDEX "products_market_name_trgm" ON "products" USING gin (market_normalize("name") gin_trgm_ops) WHERE "active" AND NOT "blocked";
CREATE INDEX "products_market_origin_trgm" ON "products" USING gin (market_normalize("origin") gin_trgm_ops) WHERE "active" AND NOT "blocked";
CREATE INDEX "products_market_description_trgm" ON "products" USING gin (market_normalize("description") gin_trgm_ops) WHERE "active" AND NOT "blocked";
CREATE INDEX "price_versions_market_filter" ON "price_versions"("segment","currency","productId","saleUnit") WHERE "current";
-- Only banners have audience and optional publication window.
ALTER TABLE "media_bindings" ADD COLUMN "audience" TEXT NOT NULL DEFAULT 'ALL' CHECK ("audience" IN ('ALL','B2C','B2B')),
 ADD COLUMN "startsAt" TIMESTAMP(3), ADD COLUMN "endsAt" TIMESTAMP(3);
ALTER TABLE "media_bindings" ADD CONSTRAINT "media_binding_schedule" CHECK (
 ("startsAt" IS NULL OR "endsAt" IS NULL OR "startsAt"<"endsAt") AND
 ("kind"='BANNER' OR ("audience"='ALL' AND "startsAt" IS NULL AND "endsAt" IS NULL))
);
