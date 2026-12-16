CREATE TABLE verified_reviews(id TEXT PRIMARY KEY,"orderId" TEXT NOT NULL REFERENCES farmer_orders(id),"customerId" TEXT NOT NULL REFERENCES users(id),"targetKind" TEXT NOT NULL CHECK("targetKind" IN ('PRODUCT','FARMER')),"targetId" TEXT NOT NULL,rating INTEGER NOT NULL CHECK(rating BETWEEN 1 AND 5),comment TEXT NOT NULL CHECK(char_length(comment)<=2000),hidden BOOLEAN NOT NULL DEFAULT false,"createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,UNIQUE("orderId","targetKind","targetId"));
CREATE INDEX verified_reviews_target_idx ON verified_reviews("targetKind","targetId",hidden,"createdAt");
CREATE TABLE review_moderations(id TEXT PRIMARY KEY,"reviewId" TEXT NOT NULL REFERENCES verified_reviews(id),"actorId" TEXT NOT NULL REFERENCES users(id),hidden BOOLEAN NOT NULL,reason TEXT NOT NULL CHECK(char_length(btrim(reason)) BETWEEN 10 AND 1000),"createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE INDEX review_moderations_review_idx ON review_moderations("reviewId","createdAt");
CREATE FUNCTION verified_review_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Immutable review'; END IF;
 IF TG_OP='UPDATE' THEN
 IF (to_jsonb(OLD)-'hidden')<>(to_jsonb(NEW)-'hidden') THEN RAISE EXCEPTION 'Immutable review'; END IF;
 RETURN NEW;
 END IF;
 IF NEW.hidden OR NOT EXISTS(SELECT 1 FROM farmer_orders o JOIN checkouts c ON c.id=o."checkoutId" JOIN rider_missions m ON m."orderId"=o.id JOIN delivery_proofs p ON p."missionId"=m.id WHERE o.id=NEW."orderId" AND c."customerId"=NEW."customerId" AND m.status='DELIVERED' AND ((NEW."targetKind"='FARMER' AND NEW."targetId"=o."farmerId") OR (NEW."targetKind"='PRODUCT' AND EXISTS(SELECT 1 FROM order_lines l WHERE l."orderId"=o.id AND l."productId"=NEW."targetId")))) THEN RAISE EXCEPTION 'Unverified purchase'; END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER verified_review_guard BEFORE INSERT OR UPDATE OR DELETE ON verified_reviews FOR EACH ROW EXECUTE FUNCTION verified_review_guard();
CREATE TRIGGER review_moderation_immutable BEFORE UPDATE OR DELETE ON review_moderations FOR EACH ROW EXECUTE FUNCTION immutable_order_snapshot();
