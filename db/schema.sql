-- PostgreSQL schema for Flower Garden backend (serve)
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  full_name TEXT,
  role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('admin', 'user', 'partner')),
  partner_credits INTEGER NOT NULL DEFAULT 0 CHECK (partner_credits >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE users ADD COLUMN IF NOT EXISTS full_name TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS role TEXT NOT NULL DEFAULT 'user';
ALTER TABLE users ADD COLUMN IF NOT EXISTS partner_credits INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('admin', 'user', 'partner'));
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'users_partner_credits_check'
  ) THEN
    ALTER TABLE users
      ADD CONSTRAINT users_partner_credits_check CHECK (partner_credits >= 0);
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS invitations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL DEFAULT '',
  template_id TEXT NOT NULL DEFAULT 'royal-heirloom',
  theme_preset TEXT NOT NULL DEFAULT 'gold',
  status TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('draft', 'published', 'archived')),
  groom_name TEXT NOT NULL DEFAULT '',
  groom_full_name TEXT NOT NULL DEFAULT '',
  bride_name TEXT NOT NULL DEFAULT '',
  bride_full_name TEXT NOT NULL DEFAULT '',
  event_date TEXT NOT NULL DEFAULT '',
  event_time TEXT NOT NULL DEFAULT '',
  location TEXT NOT NULL DEFAULT '',
  maps_url TEXT NOT NULL DEFAULT '',
  music_url TEXT NOT NULL DEFAULT '',
  hashtag TEXT NOT NULL DEFAULT '',
  footer_text TEXT NOT NULL DEFAULT '',
  content JSONB NOT NULL DEFAULT '{}'::jsonb,
  plan_tier TEXT NOT NULL DEFAULT 'gold' CHECK (plan_tier IN ('trial', 'silver', 'gold', 'platinum')),
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE invitations ADD COLUMN IF NOT EXISTS title TEXT NOT NULL DEFAULT '';
ALTER TABLE invitations ADD COLUMN IF NOT EXISTS theme_preset TEXT NOT NULL DEFAULT 'gold';
ALTER TABLE invitations ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'published';
ALTER TABLE invitations ADD COLUMN IF NOT EXISTS groom_full_name TEXT NOT NULL DEFAULT '';
ALTER TABLE invitations ADD COLUMN IF NOT EXISTS bride_full_name TEXT NOT NULL DEFAULT '';
ALTER TABLE invitations ADD COLUMN IF NOT EXISTS music_url TEXT NOT NULL DEFAULT '';
ALTER TABLE invitations ADD COLUMN IF NOT EXISTS hashtag TEXT NOT NULL DEFAULT '';
ALTER TABLE invitations ADD COLUMN IF NOT EXISTS footer_text TEXT NOT NULL DEFAULT '';
ALTER TABLE invitations ADD COLUMN IF NOT EXISTS content JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE invitations ADD COLUMN IF NOT EXISTS plan_tier TEXT NOT NULL DEFAULT 'gold';
ALTER TABLE invitations ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'invitations_status_check'
  ) THEN
    ALTER TABLE invitations
      ADD CONSTRAINT invitations_status_check CHECK (status IN ('draft', 'published', 'archived'));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'invitations_plan_tier_check'
  ) THEN
    ALTER TABLE invitations
      ADD CONSTRAINT invitations_plan_tier_check CHECK (plan_tier IN ('trial', 'silver', 'gold', 'platinum'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_invitations_user_id ON invitations (user_id);

CREATE TABLE IF NOT EXISTS guests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invitation_id UUID NOT NULL REFERENCES invitations(id) ON DELETE CASCADE,
  guest_name TEXT NOT NULL,
  whatsapp TEXT,
  category TEXT NOT NULL DEFAULT 'Umum',
  guest_code TEXT NOT NULL,
  invited_at TIMESTAMPTZ,
  invited_channel TEXT CHECK (invited_channel IN ('whatsapp', 'manual')),
  device_token_hash TEXT,
  device_locked_at TIMESTAMPTZ,
  device_label TEXT,
  device_lock_override TEXT NOT NULL DEFAULT 'inherit' CHECK (device_lock_override IN ('inherit', 'locked', 'unlocked')),
  checked_in_at TIMESTAMPTZ,
  checked_in_count INTEGER NOT NULL DEFAULT 0 CHECK (checked_in_count >= 0),
  table_label TEXT,
  first_opened_at TIMESTAMPTZ,
  last_opened_at TIMESTAMPTZ,
  open_count INTEGER NOT NULL DEFAULT 0 CHECK (open_count >= 0),
  max_pax INTEGER CHECK (max_pax IS NULL OR (max_pax >= 1 AND max_pax <= 20)),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE guests ADD COLUMN IF NOT EXISTS invited_at TIMESTAMPTZ;
ALTER TABLE guests ADD COLUMN IF NOT EXISTS invited_channel TEXT;
ALTER TABLE guests ADD COLUMN IF NOT EXISTS device_token_hash TEXT;
ALTER TABLE guests ADD COLUMN IF NOT EXISTS device_locked_at TIMESTAMPTZ;
ALTER TABLE guests ADD COLUMN IF NOT EXISTS device_label TEXT;
ALTER TABLE guests ADD COLUMN IF NOT EXISTS device_lock_override TEXT NOT NULL DEFAULT 'inherit';
ALTER TABLE guests ADD COLUMN IF NOT EXISTS checked_in_at TIMESTAMPTZ;
ALTER TABLE guests ADD COLUMN IF NOT EXISTS checked_in_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE guests ADD COLUMN IF NOT EXISTS table_label TEXT;
ALTER TABLE guests ADD COLUMN IF NOT EXISTS first_opened_at TIMESTAMPTZ;
ALTER TABLE guests ADD COLUMN IF NOT EXISTS last_opened_at TIMESTAMPTZ;
ALTER TABLE guests ADD COLUMN IF NOT EXISTS open_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE guests ADD COLUMN IF NOT EXISTS max_pax INTEGER;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'guests_invited_channel_check'
  ) THEN
    ALTER TABLE guests
      ADD CONSTRAINT guests_invited_channel_check
      CHECK (invited_channel IS NULL OR invited_channel IN ('whatsapp', 'manual'));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'guests_device_lock_override_check'
  ) THEN
    ALTER TABLE guests
      ADD CONSTRAINT guests_device_lock_override_check
      CHECK (device_lock_override IN ('inherit', 'locked', 'unlocked'));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'guests_checked_in_count_check'
  ) THEN
    ALTER TABLE guests
      ADD CONSTRAINT guests_checked_in_count_check
      CHECK (checked_in_count >= 0);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'guests_open_count_check'
  ) THEN
    ALTER TABLE guests
      ADD CONSTRAINT guests_open_count_check
      CHECK (open_count >= 0);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'guests_max_pax_check'
  ) THEN
    ALTER TABLE guests
      ADD CONSTRAINT guests_max_pax_check
      CHECK (max_pax IS NULL OR (max_pax >= 1 AND max_pax <= 20));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_guests_invitation_created ON guests (invitation_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_guests_invitation_code ON guests (invitation_id, guest_code);

CREATE TABLE IF NOT EXISTS rsvps (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invitation_id UUID NOT NULL REFERENCES invitations(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  attendance TEXT NOT NULL DEFAULT 'hadir' CHECK (attendance IN ('hadir', 'tidak', 'mungkin')),
  guests INTEGER NOT NULL DEFAULT 1 CHECK (guests >= 1),
  message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_rsvps_invitation_created ON rsvps (invitation_id, created_at DESC);

CREATE TABLE IF NOT EXISTS guest_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invitation_id UUID NOT NULL REFERENCES invitations(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  message TEXT NOT NULL,
  is_visible BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_guest_messages_visible ON guest_messages (invitation_id, is_visible, created_at DESC);

CREATE TABLE IF NOT EXISTS media_assets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invitation_id UUID NOT NULL REFERENCES invitations(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  slot TEXT NOT NULL DEFAULT 'general',
  mime_type TEXT NOT NULL CHECK (mime_type IN ('image/webp', 'image/jpeg', 'image/png')),
  size_bytes INTEGER NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 5242880),
  data BYTEA NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_media_assets_invitation ON media_assets (invitation_id, created_at DESC);

CREATE TABLE IF NOT EXISTS plans (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  price_idr INTEGER NOT NULL CHECK (price_idr >= 0),
  duration_days INTEGER,
  max_guests INTEGER,
  features JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO plans (id, name, price_idr, duration_days, max_guests, features, is_active)
VALUES
  ('trial', 'Trial Draft', 0, 7, 20, '["Kunci perangkat pertama anti-forwarding","Preview desain langsung di Client Area","Maksimal 20 tamu & aktif 7 hari uji coba"]'::jsonb, true),
  ('silver', 'Silver', 99000, 180, 150, '["Publikasi undangan 6 bulan penuh","Bebas watermark trial","Maksimal 150 tamu & link personal WA"]'::jsonb, false),
  ('gold', 'Gold', 199000, 365, NULL, '["Kunci perangkat pertama anti-forwarding","Publikasi undangan 1 tahun penuh","Semua template eksklusif & preset warna","Tamu tak terbatas, galeri foto & export Excel"]'::jsonb, true),
  ('platinum', 'Platinum', 349000, NULL, NULL, '["Kunci perangkat pertama anti-forwarding","Masa aktif selamanya (Lifetime) & White-Label","Tiket QR Tamu & Scanner Check-In Resepsionis (WO)"]'::jsonb, true)
ON CONFLICT (id) DO UPDATE SET
  name = EXCLUDED.name,
  features = EXCLUDED.features,
  is_active = EXCLUDED.is_active;

CREATE TABLE IF NOT EXISTS orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_code TEXT NOT NULL UNIQUE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  invitation_id UUID NOT NULL REFERENCES invitations(id) ON DELETE CASCADE,
  plan_id TEXT NOT NULL REFERENCES plans(id),
  amount_idr INTEGER NOT NULL CHECK (amount_idr >= 0),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'expired', 'failed', 'cancelled')),
  gateway TEXT NOT NULL DEFAULT 'midtrans',
  snap_token TEXT,
  payment_url TEXT,
  gateway_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  paid_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_orders_user_created ON orders (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_invitation_created ON orders (invitation_id, created_at DESC);

CREATE TABLE IF NOT EXISTS invitation_views (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invitation_id UUID NOT NULL REFERENCES invitations(id) ON DELETE CASCADE,
  view_date DATE NOT NULL DEFAULT CURRENT_DATE,
  total_views INTEGER NOT NULL DEFAULT 0 CHECK (total_views >= 0),
  unique_guest_opens INTEGER NOT NULL DEFAULT 0 CHECK (unique_guest_opens >= 0),
  UNIQUE (invitation_id, view_date)
);

CREATE INDEX IF NOT EXISTS idx_invitation_views_inv_date ON invitation_views (invitation_id, view_date DESC);
