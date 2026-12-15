CREATE EXTENSION IF NOT EXISTS postgis;
CREATE TABLE "infrastructure_metadata" (
  "key" TEXT PRIMARY KEY,
  "value" TEXT NOT NULL
);
