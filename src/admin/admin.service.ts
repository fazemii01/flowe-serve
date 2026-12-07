import {
  BadRequestException,
  ConflictException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { AuthService, type UserRole } from '../auth/auth.service';
import { BillingService, type PlanTier } from '../billing/billing.service';
import { DatabaseService } from '../database/database.service';

export const ALLOWED_TEMPLATE_IDS = [
  'royal-heirloom',
  'sumi-vows',
  'polaroid-doodle',
] as const;

export const ALLOWED_INVITATION_STATUSES = [
  'draft',
  'published',
  'archived',
] as const;

export interface AdminUserRow {
  id: string;
  email: string;
  full_name: string | null;
  role: UserRole;
  partner_credits: number;
  created_at: string;
  invitation_count: number;
}

export interface AdminInvitationRow {
  id: string;
  user_id: string;
  owner_email: string;
  owner_name: string | null;
  slug: string;
  title: string;
  template_id: string;
  theme_preset: string;
  status: string;
  groom_name: string;
  groom_full_name: string;
  bride_name: string;
  bride_full_name: string;
  event_date: string;
  event_time: string;
  location: string;
  maps_url: string;
  music_url: string;
  hashtag: string;
  footer_text: string;
  guest_count: number;
  rsvp_count: number;
  plan_tier: PlanTier;
  expires_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface CreateUserInput {
  email?: unknown;
  password?: unknown;
  full_name?: unknown;
  role?: unknown;
}

export interface CreateInvitationInput {
  user_id?: unknown;
  slug?: unknown;
  title?: unknown;
  template_id?: unknown;
  theme_preset?: unknown;
  status?: unknown;
  groom_name?: unknown;
  groom_full_name?: unknown;
  bride_name?: unknown;
  bride_full_name?: unknown;
  event_date?: unknown;
  event_time?: unknown;
  location?: unknown;
  maps_url?: unknown;
  music_url?: unknown;
  hashtag?: unknown;
  footer_text?: unknown;
}

function asText(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value.trim() : fallback;
}

function normalizeSlug(raw: string): string {
  return raw
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

@Injectable()
export class AdminService {
  constructor(
    private readonly db: DatabaseService,
    private readonly authService: AuthService,
    private readonly billingService: BillingService,
  ) {}

  private ensureDb(): void {
    if (!this.db.isConfigured()) {
      throw new InternalServerErrorException(
        'DATABASE_URL belum dikonfigurasi.',
      );
    }
  }

  async getOverview() {
    this.ensureDb();
    const { rows } = await this.db.query<{
      total_users: string;
      total_clients: string;
      total_invitations: string;
      published_invitations: string;
      total_guests: string;
      total_rsvps: string;
      total_messages: string;
      total_orders: string;
      paid_orders: string;
      total_revenue_idr: string;
    }>(`
      SELECT
        (SELECT count(*) FROM users) AS total_users,
        (SELECT count(*) FROM users WHERE role = 'user') AS total_clients,
        (SELECT count(*) FROM invitations) AS total_invitations,
        (SELECT count(*) FROM invitations WHERE status = 'published') AS published_invitations,
        (SELECT count(*) FROM guests) AS total_guests,
        (SELECT count(*) FROM rsvps) AS total_rsvps,
        (SELECT count(*) FROM guest_messages) AS total_messages,
        (SELECT count(*) FROM orders) AS total_orders,
        (SELECT count(*) FROM orders WHERE status = 'paid') AS paid_orders,
        (SELECT COALESCE(SUM(amount_idr) FILTER (WHERE status = 'paid'), 0) FROM orders) AS total_revenue_idr
    `);

    const stats = rows[0];
    return {
      totalUsers: Number(stats?.total_users ?? 0),
      totalClients: Number(stats?.total_clients ?? 0),
      totalInvitations: Number(stats?.total_invitations ?? 0),
      publishedInvitations: Number(stats?.published_invitations ?? 0),
      totalGuests: Number(stats?.total_guests ?? 0),
      totalRsvps: Number(stats?.total_rsvps ?? 0),
      totalMessages: Number(stats?.total_messages ?? 0),
      totalOrders: Number(stats?.total_orders ?? 0),
      paidOrders: Number(stats?.paid_orders ?? 0),
      totalRevenueIdr: Number(stats?.total_revenue_idr ?? 0),
    };
  }

  async listUsers(): Promise<AdminUserRow[]> {
    this.ensureDb();
    const { rows } = await this.db.query<AdminUserRow>(`
      SELECT
        u.id,
        u.email,
        u.full_name,
        u.role,
        u.partner_credits,
        u.created_at,
        count(i.id)::int AS invitation_count
      FROM users u
      LEFT JOIN invitations i ON i.user_id = u.id
      GROUP BY u.id
      ORDER BY u.created_at DESC
    `);
    return rows;
  }

  async createUser(
    input: CreateUserInput,
  ): Promise<Omit<AdminUserRow, 'invitation_count'>> {
    this.ensureDb();
    const email = asText(input.email).toLowerCase();
    const password = typeof input.password === 'string' ? input.password : '';
    const fullName = asText(input.full_name) || null;
    const role: UserRole =
      input.role === 'admin'
        ? 'admin'
        : input.role === 'partner'
          ? 'partner'
          : 'user';

    if (!email || !email.includes('@')) {
      throw new BadRequestException('Email tidak valid.');
    }
    if (password.length < 6) {
      throw new BadRequestException('Password minimal 6 karakter.');
    }

    const passwordHash = await this.authService.hashPassword(password);

    try {
      const { rows } = await this.db.query<
        Omit<AdminUserRow, 'invitation_count'>
      >(
        `INSERT INTO users (email, password_hash, full_name, role)
         VALUES ($1, $2, $3, $4)
         RETURNING id, email, full_name, role, partner_credits, created_at`,
        [email, passwordHash, fullName, role],
      );
      return rows[0];
    } catch (error: unknown) {
      const code = (error as { code?: string })?.code;
      if (code === '23505') {
        throw new ConflictException('Email sudah terdaftar.');
      }
      throw error;
    }
  }

  async resetUserPassword(userId: string, passwordRaw: unknown): Promise<void> {
    this.ensureDb();
    const password = typeof passwordRaw === 'string' ? passwordRaw : '';
    if (password.length < 6) {
      throw new BadRequestException('Password minimal 6 karakter.');
    }
    const passwordHash = await this.authService.hashPassword(password);
    const result = await this.db.query(
      'UPDATE users SET password_hash = $1 WHERE id = $2',
      [passwordHash, userId],
    );
    if (result.rowCount === 0) {
      throw new NotFoundException('User tidak ditemukan.');
    }
  }

  async deleteUser(userId: string, actorUserId: string): Promise<void> {
    this.ensureDb();
    if (userId === actorUserId) {
      throw new BadRequestException('Tidak dapat menghapus akun sendiri.');
    }
    const result = await this.db.query('DELETE FROM users WHERE id = $1', [
      userId,
    ]);
    if (result.rowCount === 0) {
      throw new NotFoundException('User tidak ditemukan.');
    }
  }

  async listInvitations(): Promise<AdminInvitationRow[]> {
    this.ensureDb();
    const { rows } = await this.db.query<AdminInvitationRow>(`
      SELECT
        i.id,
        i.user_id,
        u.email AS owner_email,
        u.full_name AS owner_name,
        i.slug,
        i.title,
        i.template_id,
        i.theme_preset,
        i.status,
        i.groom_name,
        i.groom_full_name,
        i.bride_name,
        i.bride_full_name,
        i.event_date,
        i.event_time,
        i.location,
        i.maps_url,
        i.music_url,
        i.hashtag,
        i.footer_text,
        (SELECT count(*)::int FROM guests g WHERE g.invitation_id = i.id) AS guest_count,
        (SELECT count(*)::int FROM rsvps r WHERE r.invitation_id = i.id) AS rsvp_count,
        i.plan_tier,
        i.expires_at,
        i.created_at,
        i.updated_at
      FROM invitations i
      JOIN users u ON u.id = i.user_id
      ORDER BY i.created_at DESC
    `);
    return rows;
  }

  async createInvitation(input: CreateInvitationInput) {
    this.ensureDb();
    const userId = asText(input.user_id);
    const slug = normalizeSlug(asText(input.slug));
    const templateId = asText(input.template_id, 'royal-heirloom');
    const themePreset = asText(input.theme_preset, 'gold');
    const status = asText(input.status, 'published');

    if (!userId || !slug) {
      throw new BadRequestException('Client dan slug undangan wajib diisi.');
    }
    if (
      !ALLOWED_TEMPLATE_IDS.includes(
        templateId as (typeof ALLOWED_TEMPLATE_IDS)[number],
      )
    ) {
      throw new BadRequestException('Template tidak valid.');
    }
    if (
      !ALLOWED_INVITATION_STATUSES.includes(
        status as (typeof ALLOWED_INVITATION_STATUSES)[number],
      )
    ) {
      throw new BadRequestException('Status undangan tidak valid.');
    }

    const groomName = asText(input.groom_name);
    const brideName = asText(input.bride_name);
    const title =
      asText(input.title) ||
      (groomName && brideName
        ? `Pernikahan ${groomName} & ${brideName}`
        : slug);

    try {
      const { rows } = await this.db.query<{ id: string; slug: string }>(
        `INSERT INTO invitations (
           user_id, slug, title, template_id, theme_preset, status,
           groom_name, groom_full_name, bride_name, bride_full_name,
           event_date, event_time, location, maps_url, music_url, hashtag, footer_text
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)
         RETURNING id, slug`,
        [
          userId,
          slug,
          title,
          templateId,
          themePreset,
          status,
          groomName,
          asText(input.groom_full_name),
          brideName,
          asText(input.bride_full_name),
          asText(input.event_date),
          asText(input.event_time),
          asText(input.location),
          asText(input.maps_url),
          asText(input.music_url),
          asText(input.hashtag),
          asText(input.footer_text),
        ],
      );
      return rows[0];
    } catch (error: unknown) {
      const code = (error as { code?: string })?.code;
      if (code === '23505') {
        throw new ConflictException('Slug undangan sudah digunakan.');
      }
      if (code === '23503') {
        throw new BadRequestException('User klien tidak ditemukan.');
      }
      throw error;
    }
  }

  async updateInvitation(id: string, input: CreateInvitationInput) {
    this.ensureDb();
    const { rows: existingRows } = await this.db.query<{
      id: string;
      user_id: string;
      slug: string;
      title: string;
      template_id: string;
      theme_preset: string;
      status: string;
      groom_name: string;
      groom_full_name: string;
      bride_name: string;
      bride_full_name: string;
      event_date: string;
      event_time: string;
      location: string;
      maps_url: string;
      music_url: string;
      hashtag: string;
      footer_text: string;
    }>('SELECT * FROM invitations WHERE id = $1 LIMIT 1', [id]);

    const current = existingRows[0];
    if (!current) {
      throw new NotFoundException('Undangan tidak ditemukan.');
    }

    const nextSlug =
      input.slug !== undefined
        ? normalizeSlug(asText(input.slug))
        : current.slug;
    const nextTemplate =
      input.template_id !== undefined
        ? asText(input.template_id)
        : current.template_id;
    const nextStatus =
      input.status !== undefined ? asText(input.status) : current.status;

    if (!nextSlug) {
      throw new BadRequestException('Slug tidak boleh kosong.');
    }
    if (
      !ALLOWED_TEMPLATE_IDS.includes(
        nextTemplate as (typeof ALLOWED_TEMPLATE_IDS)[number],
      )
    ) {
      throw new BadRequestException('Template tidak valid.');
    }
    if (
      !ALLOWED_INVITATION_STATUSES.includes(
        nextStatus as (typeof ALLOWED_INVITATION_STATUSES)[number],
      )
    ) {
      throw new BadRequestException('Status undangan tidak valid.');
    }

    try {
      await this.db.query(
        `UPDATE invitations
         SET user_id = $1,
             slug = $2,
             title = $3,
             template_id = $4,
             theme_preset = $5,
             status = $6,
             groom_name = $7,
             groom_full_name = $8,
             bride_name = $9,
             bride_full_name = $10,
             event_date = $11,
             event_time = $12,
             location = $13,
             maps_url = $14,
             music_url = $15,
             hashtag = $16,
             footer_text = $17,
             updated_at = now()
         WHERE id = $18`,
        [
          input.user_id !== undefined ? asText(input.user_id) : current.user_id,
          nextSlug,
          input.title !== undefined ? asText(input.title) : current.title,
          nextTemplate,
          input.theme_preset !== undefined
            ? asText(input.theme_preset)
            : current.theme_preset,
          nextStatus,
          input.groom_name !== undefined
            ? asText(input.groom_name)
            : current.groom_name,
          input.groom_full_name !== undefined
            ? asText(input.groom_full_name)
            : current.groom_full_name,
          input.bride_name !== undefined
            ? asText(input.bride_name)
            : current.bride_name,
          input.bride_full_name !== undefined
            ? asText(input.bride_full_name)
            : current.bride_full_name,
          input.event_date !== undefined
            ? asText(input.event_date)
            : current.event_date,
          input.event_time !== undefined
            ? asText(input.event_time)
            : current.event_time,
          input.location !== undefined
            ? asText(input.location)
            : current.location,
          input.maps_url !== undefined
            ? asText(input.maps_url)
            : current.maps_url,
          input.music_url !== undefined
            ? asText(input.music_url)
            : current.music_url,
          input.hashtag !== undefined ? asText(input.hashtag) : current.hashtag,
          input.footer_text !== undefined
            ? asText(input.footer_text)
            : current.footer_text,
          id,
        ],
      );
    } catch (error: unknown) {
      const code = (error as { code?: string })?.code;
      if (code === '23505') {
        throw new ConflictException('Slug undangan sudah digunakan.');
      }
      throw error;
    }
  }

  async deleteInvitation(id: string): Promise<void> {
    this.ensureDb();
    const result = await this.db.query(
      'DELETE FROM invitations WHERE id = $1',
      [id],
    );
    if (result.rowCount === 0) {
      throw new NotFoundException('Undangan tidak ditemukan.');
    }
  }

  async listOrders() {
    return this.billingService.listOrders('', 'admin');
  }

  async markOrderPaid(orderId: string) {
    return this.billingService.settleOrderById(orderId, 'admin');
  }

  async updateInvitationPlan(
    invitationId: string,
    input: {
      plan_tier?: unknown;
      status?: unknown;
      extend_days?: unknown;
      lifetime?: unknown;
    },
  ): Promise<AdminInvitationRow> {
    this.ensureDb();
    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        invitationId.trim(),
      )
    ) {
      throw new BadRequestException('ID undangan tidak valid.');
    }

    const planRaw =
      typeof input?.plan_tier === 'string' ? input.plan_tier.trim() : undefined;
    if (
      planRaw !== undefined &&
      planRaw !== 'trial' &&
      planRaw !== 'silver' &&
      planRaw !== 'gold' &&
      planRaw !== 'platinum'
    ) {
      throw new BadRequestException(
        'Paket harus trial, silver, gold, atau platinum.',
      );
    }

    const statusRaw =
      typeof input?.status === 'string' ? input.status.trim() : undefined;
    if (
      statusRaw !== undefined &&
      !ALLOWED_INVITATION_STATUSES.includes(
        statusRaw as (typeof ALLOWED_INVITATION_STATUSES)[number],
      )
    ) {
      throw new BadRequestException('Status undangan tidak valid.');
    }

    const lifetime = input?.lifetime === true;
    const extendDaysNum = Number(input?.extend_days);
    const extendDays =
      !lifetime && Number.isFinite(extendDaysNum) && extendDaysNum > 0
        ? Math.min(3650, Math.round(extendDaysNum))
        : null;

    const { rows } = await this.db.query<{ id: string }>(
      `UPDATE invitations
       SET plan_tier = COALESCE($1::text, plan_tier),
           status = COALESCE($2::text, status),
           expires_at = CASE
             WHEN $3::boolean THEN NULL
             WHEN $4::integer IS NOT NULL THEN
               GREATEST(COALESCE(expires_at, now()), now()) + ($4::integer * interval '1 day')
             ELSE expires_at
           END,
           updated_at = now()
       WHERE id = $5::uuid
       RETURNING id`,
      [planRaw ?? null, statusRaw ?? null, lifetime, extendDays, invitationId],
    );

    if (rows.length === 0) {
      throw new NotFoundException('Undangan tidak ditemukan.');
    }

    const all = await this.listInvitations();
    const updated = all.find((row) => row.id === invitationId);
    if (!updated) {
      throw new NotFoundException('Undangan tidak ditemukan.');
    }
    return updated;
  }

  async updatePartnerSettings(
    userId: string,
    input: { role?: unknown; creditDelta?: unknown },
  ): Promise<Omit<AdminUserRow, 'invitation_count'>> {
    this.ensureDb();

    const nextRole =
      input.role === 'partner' || input.role === 'user' ? input.role : null;
    const rawDelta =
      input.creditDelta !== undefined && input.creditDelta !== null
        ? Number(input.creditDelta)
        : 0;
    const creditDelta = Number.isFinite(rawDelta) ? Math.round(rawDelta) : 0;

    const { rows } = await this.db.query<
      Omit<AdminUserRow, 'invitation_count'>
    >(
      `UPDATE users
       SET role = COALESCE($1::text, role),
           partner_credits = GREATEST(0, partner_credits + $2::integer)
       WHERE id = $3::uuid AND role <> 'admin'
       RETURNING id, email, full_name, role, partner_credits, created_at`,
      [nextRole, creditDelta, userId],
    );

    if (rows.length === 0) {
      throw new NotFoundException(
        'User tidak ditemukan atau merupakan akun admin.',
      );
    }

    return rows[0];
  }
}
