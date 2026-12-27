ALTER TABLE artworks
  ADD COLUMN format text NOT NULL DEFAULT 'original' CHECK(format IN ('original','print','poster','postcard','limited')),
  ADD COLUMN edition_size int CHECK(edition_size BETWEEN 1 AND 10000),
  ADD CONSTRAINT edition_valid CHECK(format <> 'limited' OR (edition_size IS NOT NULL AND inventory_count <= edition_size));

CREATE TABLE studio_entries (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 kind text NOT NULL CHECK(kind IN ('journal','film','event','year','audio')),
 title jsonb NOT NULL, body jsonb NOT NULL, day date NOT NULL, media text, slug text,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE studio_slots (day date PRIMARY KEY, is_open boolean NOT NULL DEFAULT true);
CREATE TABLE commissions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES users(id),
 day date NOT NULL REFERENCES studio_slots(day), kind text NOT NULL CHECK(kind IN ('portrait','painting')),
 width_cm int NOT NULL, height_cm int NOT NULL, palette text NOT NULL, brief text NOT NULL,
 estimate int NOT NULL CHECK(estimate>0), quote int CHECK(quote>0), deposit int CHECK(deposit>0 AND deposit<=quote),
 stage text NOT NULL DEFAULT 'requested' CHECK(stage IN ('requested','quoted','funded','sketch','revision','approved','painting','ready','completed','cancelled')),
 sketch_id uuid, approved_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX booked_slot ON commissions(day) WHERE stage<>'cancelled';
CREATE TABLE commission_messages (
 id bigserial PRIMARY KEY, commission_id uuid NOT NULL REFERENCES commissions(id) ON DELETE CASCADE,
 artist boolean NOT NULL, message text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX commission_thread ON commission_messages(commission_id,id);
CREATE TABLE reviews (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES users(id),
 order_id uuid NOT NULL UNIQUE REFERENCES orders(id), author text NOT NULL, rating int NOT NULL CHECK(rating BETWEEN 1 AND 5),
 body text NOT NULL, approved boolean NOT NULL DEFAULT false, consent_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE studio_photos (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), commission_id uuid REFERENCES commissions(id) ON DELETE CASCADE,
 review_id uuid REFERENCES reviews(id) ON DELETE CASCADE, sketch boolean NOT NULL DEFAULT false,
 photo bytea NOT NULL, CHECK(num_nonnulls(commission_id,review_id)=1)
);
CREATE INDEX studio_photos_project ON studio_photos(commission_id);
CREATE INDEX studio_photos_review ON studio_photos(review_id);

CREATE TABLE promotions (
 code text PRIMARY KEY, percent int NOT NULL CHECK(percent BETWEEN 1 AND 95),
 expires date NOT NULL, active boolean NOT NULL DEFAULT true
);
ALTER TABLE users ADD COLUMN discount_percent int NOT NULL DEFAULT 0 CHECK(discount_percent BETWEEN 0 AND 95);
CREATE TABLE gift_cards (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), recipient text NOT NULL, message text NOT NULL,
 amount int NOT NULL CHECK(amount>0), balance int NOT NULL DEFAULT 0 CHECK(balance BETWEEN 0 AND amount),
 code_hash text UNIQUE, issued_at timestamptz, revoked boolean NOT NULL DEFAULT false
);
ALTER TABLE orders
 ADD COLUMN kind text NOT NULL DEFAULT 'sale' CHECK(kind IN ('sale','deposit','gift')),
 ADD COLUMN commission_id uuid REFERENCES commissions(id),
 ADD COLUMN gift_id uuid UNIQUE REFERENCES gift_cards(id),
 ADD COLUMN redeemed_id uuid REFERENCES gift_cards(id), ADD COLUMN credit_cents int NOT NULL DEFAULT 0,
 ADD COLUMN discount_cents int NOT NULL DEFAULT 0, ADD COLUMN promo text, ADD COLUMN country text,
 ADD COLUMN locale text NOT NULL DEFAULT 'en', ADD COLUMN tracking_url text,
 ADD COLUMN receipt uuid UNIQUE DEFAULT gen_random_uuid();
CREATE UNIQUE INDEX one_deposit ON orders(commission_id) WHERE status NOT IN ('cancelled','refunded');
ALTER TABLE order_items ADD COLUMN format text NOT NULL DEFAULT 'original';
CREATE TABLE certificates (
 token uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 order_id uuid NOT NULL REFERENCES orders(id), artwork_id uuid NOT NULL REFERENCES artworks(id),
 edition_number int, edition_size int, issued_at timestamptz, revoked boolean NOT NULL DEFAULT false
);
CREATE UNIQUE INDEX edition_once ON certificates(artwork_id,edition_number) WHERE NOT revoked;
CREATE TABLE auctions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), artwork_id uuid NOT NULL REFERENCES artworks(id),
 opening int NOT NULL CHECK(opening>0), increment int NOT NULL CHECK(increment>0), ends_at timestamptz NOT NULL,
 highest int, leader uuid REFERENCES users(id), winner_notified boolean NOT NULL DEFAULT false, settled boolean NOT NULL DEFAULT false
);
CREATE UNIQUE INDEX active_auction ON auctions(artwork_id) WHERE NOT settled;
CREATE TABLE bids (
 id bigserial PRIMARY KEY, auction_id uuid NOT NULL REFERENCES auctions(id), user_id uuid NOT NULL REFERENCES users(id),
 amount int NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE release_alerts (
 slug text NOT NULL, user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(slug,user_id)
);
CREATE TABLE mail_queue (
 id bigserial PRIMARY KEY, recipient text NOT NULL, subject text NOT NULL, body text NOT NULL,
 retry_at timestamptz NOT NULL DEFAULT now(), attempts int NOT NULL DEFAULT 0
);

