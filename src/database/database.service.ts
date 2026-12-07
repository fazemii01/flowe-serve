import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { Pool, type QueryResult, type QueryResultRow } from 'pg';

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

  async onModuleDestroy(): Promise<void> {
    if (this.pool) {
      await this.pool.end();
      this.pool = null;
    }
  }
}
