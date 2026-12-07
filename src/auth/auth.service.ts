import crypto from 'crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  InternalServerErrorException,
  UnauthorizedException,
} from '@nestjs/common';
import type { CookieOptions, Request } from 'express';
import { DatabaseService } from '../database/database.service';

export type UserRole = 'admin' | 'user' | 'partner';

export interface SessionUser {
  id: string;
  email: string;
  role: UserRole;
  fullName: string | null;
  partnerCredits?: number;
}

export interface VerifiedSession {
  user: SessionUser;
  persistent: boolean;
}

export interface QrTicketPayload {
  invitationId: string;
  guestCode: string;
}

interface SessionPayload {
  id: string;
  email: string;
  role: UserRole;
  fullName: string | null;
  persistent?: boolean;
  exp: number;
}

interface UserRow {
  id: string;
  email: string;
  password_hash: string;
  role: UserRole;
  full_name: string | null;
  partner_credits: number;
}

function normalizeUserRole(raw: unknown): UserRole {
  if (raw === 'admin') return 'admin';
  if (raw === 'partner') return 'partner';
  return 'user';
}

export const SESSION_COOKIE_NAME = 'fg_session';
const MIN_SESSION_TTL_DAYS = 3;
const DEFAULT_SESSION_TTL_DAYS = 7;
const DAY_MS = 1000 * 60 * 60 * 24;
const EPHEMERAL_SESSION_TTL_MS = DAY_MS;

@Injectable()
export class AuthService {
  constructor(private readonly db: DatabaseService) {}

  private getAuthSecret(): string {
    const secret = process.env.AUTH_SECRET?.trim();
    if (secret) return secret;
    if (process.env.NODE_ENV === 'production') {
      throw new Error('AUTH_SECRET environment variable must be set.');
    }
    return 'dev-only-insecure-auth-secret';
  }

  private signPayload(encodedPayload: string): string {
    return crypto
      .createHmac('sha256', this.getAuthSecret())
      .update(encodedPayload)
      .digest('base64url');
  }

  private scryptAsync(password: string, salt: string): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      crypto.scrypt(password, salt, 64, (err, derivedKey) => {
        if (err) reject(err);
        else resolve(derivedKey);
      });
    });
  }

  /**
   * Hashes a plaintext password using scrypt with a random 16-byte salt.
   */
  async hashPassword(password: string): Promise<string> {
    const salt = crypto.randomBytes(16).toString('hex');
    const derivedKey = await this.scryptAsync(password, salt);
    return `scrypt:${salt}:${derivedKey.toString('hex')}`;
  }

  /**
   * Verifies a plaintext password against a stored `scrypt:<salt>:<hash>` value.
   */
  async verifyPassword(password: string, storedHash: string): Promise<boolean> {
    const parts = storedHash.split(':');
    if (parts.length !== 3 || parts[0] !== 'scrypt') {
      return false;
    }
    const [, salt, hashHex] = parts;
    if (!salt || !hashHex) {
      return false;
    }

    const expected = Buffer.from(hashHex, 'hex');
    const actual = await this.scryptAsync(password, salt);
    if (expected.length !== actual.length) {
      return false;
    }
    return crypto.timingSafeEqual(expected, actual);
  }

  /**
   * Returns persistent session duration in milliseconds (enforced minimum of 3 days).
   */
  getPersistentSessionTtlMs(): number {
    const parsedDays = Number(process.env.SESSION_TTL_DAYS);
    const days =
      Number.isFinite(parsedDays) && parsedDays > 0
        ? Math.max(MIN_SESSION_TTL_DAYS, parsedDays)
        : DEFAULT_SESSION_TTL_DAYS;
    return Math.round(days * DAY_MS);
  }

  /**
   * Creates a signed session token for the given user.
   */
  createSessionToken(user: SessionUser, persistent = true): string {
    const ttlMs = persistent
      ? this.getPersistentSessionTtlMs()
      : EPHEMERAL_SESSION_TTL_MS;
    const payload: SessionPayload = {
      id: user.id,
      email: user.email,
      role: user.role,
      fullName: user.fullName,
      persistent,
      exp: Math.floor((Date.now() + ttlMs) / 1000),
    };
    const encodedPayload = Buffer.from(
      JSON.stringify(payload),
      'utf8',
    ).toString('base64url');
    const signature = this.signPayload(encodedPayload);
    return `${encodedPayload}.${signature}`;
  }

  /**
   * Verifies a signed session token and returns user + persistence flag if valid and unexpired.
   */
  verifySessionTokenWithMeta(token: string): VerifiedSession | null {
    const parts = token.split('.');
    if (parts.length !== 2) return null;

    const [encodedPayload, providedSig] = parts;
    if (!encodedPayload || !providedSig) return null;

    const expectedSig = this.signPayload(encodedPayload);
    const providedBuf = Buffer.from(providedSig, 'utf8');
    const expectedBuf = Buffer.from(expectedSig, 'utf8');
    if (providedBuf.length !== expectedBuf.length) return null;
    if (!crypto.timingSafeEqual(providedBuf, expectedBuf)) return null;

    try {
      const parsed = JSON.parse(
        Buffer.from(encodedPayload, 'base64url').toString('utf8'),
      ) as Partial<SessionPayload>;
      if (!parsed.id || !parsed.email || typeof parsed.exp !== 'number') {
        return null;
      }
      if (parsed.exp < Math.floor(Date.now() / 1000)) {
        return null;
      }
      return {
        user: {
          id: parsed.id,
          email: parsed.email,
          role: normalizeUserRole(parsed.role),
          fullName: parsed.fullName ?? null,
        },
        persistent: parsed.persistent !== false,
      };
    } catch {
      return null;
    }
  }

  /**
   * Verifies a signed session token and returns the session user if valid and unexpired.
   */
  verifySessionToken(token: string): SessionUser | null {
    return this.verifySessionTokenWithMeta(token)?.user ?? null;
  }

  /**
   * Signs an unforgeable reception QR ticket token scoped to one invitation and guest code.
   */
  createQrTicketToken(invitationId: string, guestCode: string): string {
    const encoded = Buffer.from(
      JSON.stringify({ i: invitationId, c: guestCode }),
      'utf8',
    ).toString('base64url');
    const sig = this.signPayload(`qr:${encoded}`);
    return `fgqr1.${encoded}.${sig}`;
  }

  /**
   * Verifies a signed reception QR ticket token using timing-safe signature comparison.
   */
  verifyQrTicketToken(token: string): QrTicketPayload | null {
    const parts = token.trim().split('.');
    if (parts.length !== 3 || parts[0] !== 'fgqr1') return null;

    const [, encoded, providedSig] = parts;
    if (!encoded || !providedSig) return null;

    const expectedSig = this.signPayload(`qr:${encoded}`);
    const a = Buffer.from(providedSig, 'utf8');
    const b = Buffer.from(expectedSig, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

    try {
      const parsed = JSON.parse(
        Buffer.from(encoded, 'base64url').toString('utf8'),
      ) as { i?: unknown; c?: unknown };
      if (typeof parsed.i !== 'string' || typeof parsed.c !== 'string') {
        return null;
      }
      const invitationId = parsed.i.trim();
      const guestCode = parsed.c.trim();
      if (!invitationId || !guestCode) return null;
      return { invitationId, guestCode };
    } catch {
      return null;
    }
  }

  private resolveSameSitePolicy(): 'lax' | 'strict' | 'none' {
    const raw = process.env.COOKIE_SAME_SITE?.trim().toLowerCase();
    if (raw === 'strict' || raw === 'none' || raw === 'lax') {
      return raw;
    }
    return 'lax';
  }

  private isHttpsRequest(req?: Request): boolean {
    const envSecure = process.env.COOKIE_SECURE?.trim().toLowerCase();
    if (envSecure === 'true') return true;
    if (envSecure === 'false') return false;

    const forwardedProto = String(req?.headers['x-forwarded-proto'] ?? '')
      .split(',')[0]
      .trim()
      .toLowerCase();
    return Boolean(req?.secure || forwardedProto === 'https');
  }

  getSessionCookieOptions(
    req?: Request,
    options: { persistent?: boolean; clear?: boolean } = {},
  ): CookieOptions {
    const sameSite = this.resolveSameSitePolicy();
    const secure = this.isHttpsRequest(req) || sameSite === 'none';

    const cookieOptions: CookieOptions = {
      httpOnly: true,
      sameSite,
      secure,
      path: '/',
    };

    if (!options.clear && options.persistent !== false) {
      cookieOptions.maxAge = this.getPersistentSessionTtlMs();
    }

    return cookieOptions;
  }

  async login(emailRaw: string, password: string): Promise<SessionUser> {
    if (!this.db.isConfigured()) {
      throw new InternalServerErrorException('Database belum dikonfigurasi.');
    }

    const email = emailRaw.trim();
    if (!email || !password) {
      throw new BadRequestException('Email dan password wajib diisi.');
    }

    const { rows } = await this.db.query<UserRow>(
      'SELECT id, email, password_hash, role, full_name, partner_credits FROM users WHERE lower(email) = lower($1) LIMIT 1',
      [email],
    );

    const user = rows[0];
    if (!user || !(await this.verifyPassword(password, user.password_hash))) {
      throw new UnauthorizedException(
        'Email atau password salah. Silakan cek kembali.',
      );
    }

    return {
      id: user.id,
      email: user.email,
      role: normalizeUserRole(user.role),
      fullName: user.full_name ?? null,
      partnerCredits: Number(user.partner_credits ?? 0),
    };
  }

  async getUserById(userId: string): Promise<SessionUser | null> {
    if (!this.db.isConfigured()) {
      return null;
    }
    const { rows } = await this.db.query<Omit<UserRow, 'password_hash'>>(
      'SELECT id, email, role, full_name, partner_credits FROM users WHERE id = $1 LIMIT 1',
      [userId],
    );
    const user = rows[0];
    if (!user) return null;
    return {
      id: user.id,
      email: user.email,
      role: normalizeUserRole(user.role),
      fullName: user.full_name ?? null,
      partnerCredits: Number(user.partner_credits ?? 0),
    };
  }

  async register(input: {
    email: string;
    password: string;
    fullName?: string;
    templateId?: string;
  }): Promise<SessionUser> {
    if (!this.db.isConfigured()) {
      throw new InternalServerErrorException('Database belum dikonfigurasi.');
    }

    const email = input.email.trim().toLowerCase();
    const password = input.password;
    const fullName = input.fullName?.trim() || null;

    if (!email || !email.includes('@')) {
      throw new BadRequestException('Email tidak valid.');
    }
    if (password.length < 6) {
      throw new BadRequestException('Password minimal 6 karakter.');
    }

    const templateMap: Record<string, string> = {
      'tema-1': 'royal-heirloom',
      'tema-2': 'sumi-vows',
      'tema-3': 'polaroid-doodle',
      'royal-heirloom': 'royal-heirloom',
      'sumi-vows': 'sumi-vows',
      'polaroid-doodle': 'polaroid-doodle',
    };
    const templateId =
      templateMap[input.templateId?.trim() ?? ''] ?? 'royal-heirloom';

    const passwordHash = await this.hashPassword(password);

    let createdUser: Omit<UserRow, 'password_hash'>;
    try {
      const { rows } = await this.db.query<Omit<UserRow, 'password_hash'>>(
        `INSERT INTO users (email, password_hash, full_name, role)
         VALUES ($1, $2, $3, 'user')
         RETURNING id, email, role, full_name`,
        [email, passwordHash, fullName],
      );
      createdUser = rows[0];
    } catch (error: unknown) {
      const code = (error as { code?: string })?.code;
      if (code === '23505') {
        throw new ConflictException('Email sudah terdaftar.');
      }
      throw error;
    }

    const draftSlug = `undangan-${crypto.randomBytes(3).toString('hex')}`;
    await this.db.query(
      `INSERT INTO invitations (
         user_id, slug, title, template_id, theme_preset, status,
         plan_tier, expires_at, groom_name, bride_name
       )
       VALUES ($1, $2, $3, $4, $5, 'draft', 'trial', now() + interval '7 days', 'Nama Pria', 'Nama Wanita')`,
      [
        createdUser.id,
        draftSlug,
        `Undangan ${fullName || email}`,
        templateId,
        templateId === 'sumi-vows'
          ? 'vermilion'
          : templateId === 'polaroid-doodle'
            ? 'sage'
            : 'gold',
      ],
    );

    return {
      id: createdUser.id,
      email: createdUser.email,
      role: 'user',
      fullName: createdUser.full_name ?? null,
    };
  }
}
