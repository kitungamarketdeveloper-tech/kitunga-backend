CREATE TABLE register_preferences (
  "userId" TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  days INTEGER NOT NULL CHECK (days BETWEEN 1 AND 366),
  "pageSize" INTEGER NOT NULL CHECK ("pageSize" BETWEEN 1 AND 100),
  currency TEXT NOT NULL CHECK (currency IN ('ALL','USD','CDF')),
  "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE INDEX register_orders_created ON farmer_orders ("createdAt",id);
CREATE INDEX register_missions_assigned ON rider_missions ("assignedAt",id);
CREATE INDEX register_payments_created ON payment_intents ("createdAt",id);
CREATE INDEX register_disbursements_created ON disbursements ("createdAt",id);
CREATE INDEX register_settlements_paid ON rider_settlements ("paidAt",id);
