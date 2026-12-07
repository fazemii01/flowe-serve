import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import {
  Pool,
  type PoolClient,
  type QueryResult,
  type QueryResultRow,
} from 'pg';

@Injectable()
export class DatabaseService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(DatabaseService.name);
  private pool: Pool | null = null;

  isConfigured(): boolean {
    return Boolean(process.env.DATABASE_URL?.trim());
  }

  private getPool(): Pool {
    const connectionString = process.env.DATABASE_URL?.trim();
    if (!connectionString) {
      throw new Error('DATABASE_URL environment variable is not configured.');
    }

    if (!this.pool) {
      this.pool = new Pool({
        connectionString,
        max: 10,
        idleTimeoutMillis: 30_000,
        connectionTimeoutMillis: 10_000,
      });
    }

    return this.pool;
  }

  async onModuleInit(): Promise<void> {
    if (!this.isConfigured()) return;
    try {
      await this.query(
        'ALTER TABLE users ADD COLUMN IF NOT EXISTS partner_credits INTEGER NOT NULL DEFAULT 0',
      );
      await this.query(
        'ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check',
      );
      await this.query(
        "ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('admin', 'user', 'partner'))",
      );
      await this.query(`
        DO $$
        BEGIN
          IF NOT EXISTS (
            SELECT 1 FROM pg_constraint WHERE conname = 'users_partner_credits_check'
          ) THEN
            ALTER TABLE users
              ADD CONSTRAINT users_partner_credits_check CHECK (partner_credits >= 0);
          END IF;
        END $$;
      `);
      await this.query(
        "ALTER TABLE invitations ADD COLUMN IF NOT EXISTS content JSONB NOT NULL DEFAULT '{}'::jsonb",
      );
      await this.query(`
        CREATE TABLE IF NOT EXISTS media_assets (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          invitation_id UUID NOT NULL REFERENCES invitations(id) ON DELETE CASCADE,
          user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          slot TEXT NOT NULL DEFAULT 'general',
          mime_type TEXT NOT NULL CHECK (mime_type IN ('image/webp', 'image/jpeg', 'image/png')),
          size_bytes INTEGER NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 5242880),
          data BYTEA NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )
      `);
      await this.query(
        'CREATE INDEX IF NOT EXISTS idx_media_assets_invitation ON media_assets (invitation_id, created_at DESC)',
      );
      await this.query(
        'ALTER TABLE guests ADD COLUMN IF NOT EXISTS invited_at TIMESTAMPTZ',
      );
      await this.query(
        'ALTER TABLE guests ADD COLUMN IF NOT EXISTS invited_channel TEXT',
      );
      await this.query(
        'ALTER TABLE guests ADD COLUMN IF NOT EXISTS device_token_hash TEXT',
      );
      await this.query(
        'ALTER TABLE guests ADD COLUMN IF NOT EXISTS device_locked_at TIMESTAMPTZ',
      );
      await this.query(
        'ALTER TABLE guests ADD COLUMN IF NOT EXISTS device_label TEXT',
      );
      await this.query(
        "ALTER TABLE guests ADD COLUMN IF NOT EXISTS device_lock_override TEXT NOT NULL DEFAULT 'inherit'",
      );
      await this.query(
        'ALTER TABLE guests ADD COLUMN IF NOT EXISTS checked_in_at TIMESTAMPTZ',
      );
      await this.query(
        'ALTER TABLE guests ADD COLUMN IF NOT EXISTS checked_in_count INTEGER NOT NULL DEFAULT 0',
      );
      await this.query(
        'ALTER TABLE guests ADD COLUMN IF NOT EXISTS table_label TEXT',
      );
      await this.query(
        'ALTER TABLE guests ADD COLUMN IF NOT EXISTS first_opened_at TIMESTAMPTZ',
      );
      await this.query(
        'ALTER TABLE guests ADD COLUMN IF NOT EXISTS last_opened_at TIMESTAMPTZ',
      );
      await this.query(
        'ALTER TABLE guests ADD COLUMN IF NOT EXISTS open_count INTEGER NOT NULL DEFAULT 0',
      );
      await this.query(
        'ALTER TABLE guests ADD COLUMN IF NOT EXISTS max_pax INTEGER',
      );
      await this.query(`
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
            SELECT 1 FROM pg_constraint WHERE conname = 'guests_max_pax_check'
          ) THEN
            ALTER TABLE guests
              ADD CONSTRAINT guests_max_pax_check
              CHECK (max_pax IS NULL OR (max_pax >= 1 AND max_pax <= 20));
          END IF;
        END $$;
      `);
      await this.query(
        "ALTER TABLE invitations ADD COLUMN IF NOT EXISTS plan_tier TEXT NOT NULL DEFAULT 'gold'",
      );
      await this.query(
        'ALTER TABLE invitations ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ',
      );
      await this.query(`
        DO $$
        BEGIN
          IF NOT EXISTS (
            SELECT 1 FROM pg_constraint WHERE conname = 'invitations_plan_tier_check'
          ) THEN
            ALTER TABLE invitations
              ADD CONSTRAINT invitations_plan_tier_check
              CHECK (plan_tier IN ('trial', 'silver', 'gold', 'platinum'));
          END IF;
        END $$;
      `);
      await this.query(`
        CREATE TABLE IF NOT EXISTS plans (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          price_idr INTEGER NOT NULL CHECK (price_idr >= 0),
          duration_days INTEGER,
          max_guests INTEGER,
          features JSONB NOT NULL DEFAULT '[]'::jsonb,
          is_active BOOLEAN NOT NULL DEFAULT true,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )
      `);
      await this.query(`
        INSERT INTO plans (id, name, price_idr, duration_days, max_guests, features, is_active)
        VALUES
          ('trial', 'Trial Draft', 0, 7, 20, '["Kunci perangkat pertama anti-forwarding","Preview desain langsung di Client Area","Maksimal 20 tamu & aktif 7 hari uji coba"]'::jsonb, true),
          ('silver', 'Silver', 99000, 180, 150, '["Publikasi undangan 6 bulan penuh","Bebas watermark trial","Maksimal 150 tamu & link personal WA"]'::jsonb, false),
          ('gold', 'Gold', 199000, 365, NULL, '["Kunci perangkat pertama anti-forwarding","Publikasi undangan 1 tahun penuh","Semua template eksklusif & preset warna","Tamu tak terbatas, galeri foto & export Excel"]'::jsonb, true),
          ('platinum', 'Platinum', 349000, NULL, NULL, '["Kunci perangkat pertama anti-forwarding","Masa aktif selamanya (Lifetime) & White-Label","Tiket QR Tamu & Scanner Check-In Resepsionis (WO)"]'::jsonb, true)
        ON CONFLICT (id) DO UPDATE SET
          name = EXCLUDED.name,
          features = EXCLUDED.features,
          is_active = EXCLUDED.is_active
      `);
      await this.query(`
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
        )
      `);
      await this.query(
        'CREATE INDEX IF NOT EXISTS idx_orders_user_created ON orders (user_id, created_at DESC)',
      );
      await this.query(
        'CREATE INDEX IF NOT EXISTS idx_orders_invitation_created ON orders (invitation_id, created_at DESC)',
      );
      await this.query(`
        CREATE TABLE IF NOT EXISTS invitation_views (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          invitation_id UUID NOT NULL REFERENCES invitations(id) ON DELETE CASCADE,
          view_date DATE NOT NULL DEFAULT CURRENT_DATE,
          total_views INTEGER NOT NULL DEFAULT 0 CHECK (total_views >= 0),
          unique_guest_opens INTEGER NOT NULL DEFAULT 0 CHECK (unique_guest_opens >= 0),
          UNIQUE (invitation_id, view_date)
        )
      `);
      await this.query(
        'CREATE INDEX IF NOT EXISTS idx_invitation_views_inv_date ON invitation_views (invitation_id, view_date DESC)',
      );
    } catch (error) {
      this.logger.warn(
        `Skipping startup schema check: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  /**
   * Executes a parameterized SQL query against the shared PostgreSQL pool.
   */
  async query<T extends QueryResultRow = QueryResultRow>(
    text: string,
    params: unknown[] = [],
  ): Promise<QueryResult<T>> {
    return this.getPool().query<T>(text, params);
  }

  /**
   * Executes a callback inside a PostgreSQL transaction (`BEGIN`/`COMMIT`/`ROLLBACK`).
   */
  async transaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await this.getPool().connect();
    try {
      await client.query('BEGIN');
      const result = await fn(client);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.pool) {
      await this.pool.end();
      this.pool = null;
    }
  }
}
