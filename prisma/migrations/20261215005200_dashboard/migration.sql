CREATE INDEX dashboard_allocated_idx ON order_escrows ("allocatedAt", "orderId");
CREATE INDEX dashboard_settled_idx ON order_escrows (state, "settledAt");
CREATE INDEX dashboard_delivered_idx ON rider_missions (status, "closedAt");
