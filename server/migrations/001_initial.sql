CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE TYPE user_role AS ENUM ('customer','admin');
CREATE TYPE artwork_status AS ENUM ('draft','available','reserved','sold','archived');
CREATE TYPE order_status AS ENUM ('pending_payment','paid','processing','shipped','completed','cancelled','refunded');
CREATE TYPE membership_status AS ENUM ('pending','active','paused','cancelled','expired');
CREATE TYPE notification_kind AS ENUM ('order','collection','membership','system');
CREATE TABLE users (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text NOT NULL UNIQUE,
 password_hash text NOT NULL, display_name text NOT NULL DEFAULT '', role user_role NOT NULL DEFAULT 'customer',
 email_verified_at timestamptz, disabled_at timestamptz, locale text NOT NULL DEFAULT 'en' CHECK(locale IN ('en','fr','ua')),
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE sessions (
 sid text PRIMARY KEY, user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 csrf_hash text NOT NULL, expires_at timestamptz NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sessions_expiry_idx ON sessions(expires_at);
CREATE TABLE password_reset_tokens (
 token_hash text PRIMARY KEY, user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 expires_at timestamptz NOT NULL, used_at timestamptz
);
CREATE TABLE collections (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), slug text NOT NULL UNIQUE,
 title jsonb NOT NULL, description jsonb NOT NULL DEFAULT '{}', visibility text NOT NULL DEFAULT 'public' CHECK(visibility IN ('public','members','invitation')),
 status text NOT NULL DEFAULT 'draft' CHECK(status IN ('coming_soon','preview_available','early_access','public_release','archived','draft')),
 release_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE artworks (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), slug text NOT NULL UNIQUE,
 title jsonb NOT NULL, description jsonb NOT NULL DEFAULT '{}', price_cents integer NOT NULL CHECK(price_cents>=0), currency char(3) NOT NULL DEFAULT 'CAD',
 width_cm numeric(7,2) CHECK(width_cm>0), height_cm numeric(7,2) CHECK(height_cm>0), depth_cm numeric(7,2) CHECK(depth_cm>0),
 technique jsonb NOT NULL DEFAULT '{}', materials jsonb NOT NULL DEFAULT '{}', style text, colors text[] NOT NULL DEFAULT '{}',
 status artwork_status NOT NULL DEFAULT 'draft', inventory_count integer NOT NULL DEFAULT 1 CHECK(inventory_count>=0),
 collection_id uuid REFERENCES collections(id) ON DELETE SET NULL, published_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX artworks_public_idx ON artworks(status,published_at);
CREATE TABLE artwork_images (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), artwork_id uuid NOT NULL REFERENCES artworks(id) ON DELETE CASCADE,
 url text NOT NULL, alt_text jsonb NOT NULL DEFAULT '{}', width integer, height integer, position integer NOT NULL DEFAULT 0,
 is_primary boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(artwork_id,position)
);
CREATE UNIQUE INDEX artwork_one_primary_image ON artwork_images(artwork_id) WHERE is_primary;
CREATE TABLE orders (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid REFERENCES users(id) ON DELETE SET NULL,
 email text NOT NULL, status order_status NOT NULL DEFAULT 'pending_payment', currency char(3) NOT NULL DEFAULT 'CAD',
 subtotal_cents integer NOT NULL CHECK(subtotal_cents>=0), tax_cents integer NOT NULL DEFAULT 0 CHECK(tax_cents>=0), shipping_cents integer NOT NULL DEFAULT 0 CHECK(shipping_cents>=0), total_cents integer NOT NULL CHECK(total_cents>=0),
 shipping_address jsonb NOT NULL, stripe_session_id text UNIQUE, stripe_payment_intent text UNIQUE,
 fulfillment_reference text, paid_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX orders_user_idx ON orders(user_id,created_at DESC);
CREATE TABLE order_items (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
 artwork_id uuid REFERENCES artworks(id) ON DELETE SET NULL, artwork_title jsonb NOT NULL,
 unit_price_cents integer NOT NULL CHECK(unit_price_cents>=0), quantity integer NOT NULL CHECK(quantity>0), UNIQUE(order_id,artwork_id)
);
CREATE TABLE wishlist_items (
 user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE, artwork_id uuid NOT NULL REFERENCES artworks(id) ON DELETE CASCADE,
 created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(user_id,artwork_id)
);
CREATE TABLE moodboards (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 title text NOT NULL CHECK(length(title) BETWEEN 1 AND 120), description text NOT NULL DEFAULT '', layout text NOT NULL DEFAULT 'editorial', background text NOT NULL DEFAULT 'paper', is_public boolean NOT NULL DEFAULT false,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX moodboards_owner_idx ON moodboards(user_id,updated_at DESC);
CREATE TABLE moodboard_items (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), moodboard_id uuid NOT NULL REFERENCES moodboards(id) ON DELETE CASCADE,
 artwork_id uuid REFERENCES artworks(id) ON DELETE SET NULL, item_type text NOT NULL CHECK(item_type IN ('artwork','note','heading','color')),
 text_value text NOT NULL DEFAULT '', color_hex char(7) CHECK(color_hex IS NULL OR color_hex ~ '^#[0-9A-Fa-f]{6}$'), position integer NOT NULL CHECK(position>=0),
 created_at timestamptz NOT NULL DEFAULT now(), CHECK((item_type='artwork' AND artwork_id IS NOT NULL) OR item_type<>'artwork'), UNIQUE(moodboard_id,position)
);
CREATE TABLE memberships (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 level text NOT NULL CHECK(level IN ('enthusiast','collector','vip')), status membership_status NOT NULL DEFAULT 'pending',
 provider_reference text UNIQUE, started_at timestamptz, ends_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX memberships_one_current ON memberships(user_id) WHERE status IN ('pending','active','paused');
CREATE TABLE notifications (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 kind notification_kind NOT NULL, title jsonb NOT NULL, body jsonb NOT NULL DEFAULT '{}', read_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX notifications_user_idx ON notifications(user_id,created_at DESC);
CREATE TABLE contact_inquiries (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid REFERENCES users(id) ON DELETE SET NULL,
 name text NOT NULL, email text NOT NULL, subject text NOT NULL DEFAULT '', message text NOT NULL,
 status text NOT NULL DEFAULT 'new' CHECK(status IN ('new','reviewing','replied','closed')), locale text NOT NULL DEFAULT 'en',
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE announcements (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), title jsonb NOT NULL, body jsonb NOT NULL DEFAULT '{}', visibility text NOT NULL DEFAULT 'public' CHECK(visibility IN ('public','members')),
 published_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE analytics_events (
 id bigserial PRIMARY KEY, user_id uuid REFERENCES users(id) ON DELETE SET NULL, event_name text NOT NULL,
 artwork_id uuid REFERENCES artworks(id) ON DELETE SET NULL, collection_id uuid REFERENCES collections(id) ON DELETE SET NULL, metadata jsonb NOT NULL DEFAULT '{}', created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE content_blocks (
 key text PRIMARY KEY, value jsonb NOT NULL, updated_by uuid REFERENCES users(id) ON DELETE SET NULL, updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE collection_access_codes (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), collection_id uuid NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
 code_hash text NOT NULL, expires_at timestamptz, max_uses integer CHECK(max_uses IS NULL OR max_uses>0), uses integer NOT NULL DEFAULT 0 CHECK(uses>=0), created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX access_code_collection_idx ON collection_access_codes(collection_id);
