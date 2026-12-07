import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import * as crypto from 'crypto';
import {
  AuthService,
  SESSION_COOKIE_NAME,
  type UserRole,
} from '../auth/auth.service';
import { DatabaseService } from '../database/database.service';
import type { InvitationContent } from '../invitations/invitation-content';

export type InvitedChannel = 'whatsapp' | 'manual';
export type DeviceLockOverride = 'inherit' | 'locked' | 'unlocked';

export interface GuestRow {
  id: string;
  guest_name: string;
  whatsapp: string | null;
  category: string;
  guest_code: string;
  invited_at: string | null;
  invited_channel: InvitedChannel | null;
  device_locked_at: string | null;
  device_label: string | null;
  device_lock_override: DeviceLockOverride;
  checked_in_at: string | null;
  checked_in_count: number;
  table_label: string | null;
  first_opened_at: string | null;
  last_opened_at: string | null;
  open_count: number;
  max_pax: number | null;
}

export interface InvitationAnalyticsResponse {
  funnel: {
    invitedCount: number;
    openedCount: number;
    rsvpConfirmedCount: number;
    totalViews: number;
  };
  dailyViews: Array<{
    date: string;
    totalViews: number;
    uniqueGuestOpens: number;
  }>;
}

export interface CheckinStatsResponse {
  invitation: {
    id: string;
    slug: string;
    title: string;
    groom_name: string;
    bride_name: string;
    event_date: string;
    location: string;
  };
  stats: {
    totalInvited: number;
    checkedInGuests: number;
    totalPaxArrived: number;
  };
  recentArrivals: GuestRow[];
  guests: GuestRow[];
}

export interface CheckinScanResult {
  status: 'checked_in' | 'already_checked_in' | 'invalid' | 'wrong_event';
  message: string;
  guest?: GuestRow;
  stats: {
    totalInvited: number;
    checkedInGuests: number;
    totalPaxArrived: number;
  };
}

const GUEST_RETURNING_COLS =
  'id, guest_name, whatsapp, category, guest_code, invited_at, invited_channel, device_locked_at, device_label, device_lock_override, checked_in_at, checked_in_count, table_label, first_opened_at, last_opened_at, open_count, max_pax';
const GUEST_RETURNING_ALIASED =
  'g.id, g.guest_name, g.whatsapp, g.category, g.guest_code, g.invited_at, g.invited_channel, g.device_locked_at, g.device_label, g.device_lock_override, g.checked_in_at, g.checked_in_count, g.table_label, g.first_opened_at, g.last_opened_at, g.open_count, g.max_pax';
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface IncomingGuestInput {
  guest_name?: unknown;
  whatsapp?: unknown;
  category?: unknown;
  guest_code?: unknown;
}

@Injectable()
export class GuestsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly authService: AuthService,
  ) {}

  private async assertOwnership(
    invitationId: string,
    userId: string,
    role: UserRole,
  ): Promise<void> {
    if (role === 'admin') {
      const { rowCount } = await this.db.query(
        'SELECT 1 FROM invitations WHERE id = $1 LIMIT 1',
        [invitationId],
      );
      if ((rowCount ?? 0) === 0) {
        throw new NotFoundException('Undangan tidak ditemukan.');
      }
      return;
    }

    const { rowCount } = await this.db.query(
      'SELECT 1 FROM invitations WHERE id = $1 AND user_id = $2 LIMIT 1',
      [invitationId, userId],
    );
    if ((rowCount ?? 0) === 0) {
      throw new NotFoundException('Undangan tidak ditemukan.');
    }
  }

  async listByInvitation(
    userId: string,
    role: UserRole,
    invitationId: string,
  ): Promise<GuestRow[]> {
    if (!this.db.isConfigured()) {
      throw new InternalServerErrorException(
        'DATABASE_URL belum dikonfigurasi.',
      );
    }

    const trimmedId = invitationId.trim();
    if (!trimmedId) {
      throw new BadRequestException('invitationId wajib diisi.');
    }

    await this.assertOwnership(trimmedId, userId, role);

    const { rows } = await this.db.query<GuestRow>(
      `SELECT ${GUEST_RETURNING_COLS}
       FROM guests
       WHERE invitation_id = $1
       ORDER BY created_at DESC`,
      [trimmedId],
    );

    return rows;
  }

  async bulkInsert(
    userId: string,
    role: UserRole,
    invitationId: string,
    rawGuests: IncomingGuestInput[],
  ): Promise<number> {
    if (!this.db.isConfigured()) {
      throw new InternalServerErrorException(
        'DATABASE_URL belum dikonfigurasi.',
      );
    }

    const trimmedId = invitationId.trim();
    if (!trimmedId || rawGuests.length === 0) {
      throw new BadRequestException('Data tamu tidak valid.');
    }

    await this.assertOwnership(trimmedId, userId, role);

    const validGuests = rawGuests
      .map((g) => ({
        guest_name: typeof g.guest_name === 'string' ? g.guest_name.trim() : '',
        whatsapp:
          typeof g.whatsapp === 'string' && g.whatsapp.trim()
            ? g.whatsapp.trim()
            : null,
        category:
          typeof g.category === 'string' && g.category.trim()
            ? g.category.trim()
            : 'Umum',
        guest_code:
          typeof g.guest_code === 'string' && g.guest_code.trim()
            ? g.guest_code.trim()
            : Math.random().toString(36).substring(2, 8),
      }))
      .filter((g) => g.guest_name.length > 0);

    if (validGuests.length === 0) {
      throw new BadRequestException('Tidak ada nama tamu yang valid.');
    }

    const values: unknown[] = [];
    const placeholders = validGuests.map((g, index) => {
      const offset = index * 5;
      values.push(
        trimmedId,
        g.guest_name,
        g.whatsapp,
        g.category,
        g.guest_code,
      );
      return `($${offset + 1}, $${offset + 2}, $${offset + 3}, $${offset + 4}, $${offset + 5})`;
    });

    const result = await this.db.query(
      `INSERT INTO guests (invitation_id, guest_name, whatsapp, category, guest_code)
       VALUES ${placeholders.join(', ')}`,
      values,
    );

    return result.rowCount ?? validGuests.length;
  }

  async deleteGuest(
    userId: string,
    role: UserRole,
    guestId: string,
  ): Promise<void> {
    if (!this.db.isConfigured()) {
      throw new InternalServerErrorException(
        'DATABASE_URL belum dikonfigurasi.',
      );
    }

    const result =
      role === 'admin'
        ? await this.db.query('DELETE FROM guests WHERE id = $1', [guestId])
        : await this.db.query(
            `DELETE FROM guests g
             USING invitations i
             WHERE g.id = $1 AND g.invitation_id = i.id AND i.user_id = $2`,
            [guestId, userId],
          );

    if (result.rowCount === 0) {
      throw new NotFoundException('Data tamu tidak ditemukan.');
    }
  }

  private async executeGuestUpdate(
    userId: string,
    role: UserRole,
    guestId: string,
    setClause: string,
    extraParams: unknown[] = [],
  ): Promise<GuestRow> {
    if (!this.db.isConfigured()) {
      throw new InternalServerErrorException(
        'DATABASE_URL belum dikonfigurasi.',
      );
    }

    const trimmedGuestId = guestId.trim();
    if (!UUID_PATTERN.test(trimmedGuestId)) {
      throw new BadRequestException('ID tamu tidak valid.');
    }

    const idIndex = extraParams.length + 1;
    const ownerIndex = extraParams.length + 2;

    const queryText =
      role === 'admin'
        ? `UPDATE guests g
           SET ${setClause}
           WHERE g.id = $${idIndex}::uuid
           RETURNING ${GUEST_RETURNING_ALIASED}`
        : `UPDATE guests g
           SET ${setClause}
           FROM invitations i
           WHERE g.id = $${idIndex}::uuid
             AND g.invitation_id = i.id
             AND i.user_id = $${ownerIndex}::uuid
           RETURNING ${GUEST_RETURNING_ALIASED}`;

    const params =
      role === 'admin'
        ? [...extraParams, trimmedGuestId]
        : [...extraParams, trimmedGuestId, userId];

    const { rows } = await this.db.query<GuestRow>(queryText, params);
    if (rows.length === 0) {
      throw new NotFoundException('Data tamu tidak ditemukan.');
    }

    return rows[0];
  }

  async updateInviteStatus(
    userId: string,
    role: UserRole,
    guestId: string,
    invited: boolean,
    channel?: unknown,
  ): Promise<GuestRow> {
    const nextChannel: InvitedChannel | null = invited
      ? channel === 'whatsapp'
        ? 'whatsapp'
        : 'manual'
      : null;

    return this.executeGuestUpdate(
      userId,
      role,
      guestId,
      'invited_at = CASE WHEN $1::boolean THEN COALESCE(g.invited_at, now()) ELSE NULL END, invited_channel = $2::text',
      [invited, nextChannel],
    );
  }

  async resetDeviceLock(
    userId: string,
    role: UserRole,
    guestId: string,
  ): Promise<GuestRow> {
    return this.executeGuestUpdate(
      userId,
      role,
      guestId,
      'device_token_hash = NULL, device_locked_at = NULL, device_label = NULL',
    );
  }

  async updateDeviceLockOverride(
    userId: string,
    role: UserRole,
    guestId: string,
    rawOverride: unknown,
  ): Promise<GuestRow> {
    if (
      rawOverride !== 'inherit' &&
      rawOverride !== 'locked' &&
      rawOverride !== 'unlocked'
    ) {
      throw new BadRequestException(
        'Nilai override harus inherit, locked, atau unlocked.',
      );
    }

    return this.executeGuestUpdate(
      userId,
      role,
      guestId,
      'device_lock_override = $1::text',
      [rawOverride],
    );
  }

  async updateTableLabel(
    userId: string,
    role: UserRole,
    guestId: string,
    rawTableLabel: unknown,
  ): Promise<GuestRow> {
    const cleaned =
      typeof rawTableLabel === 'string' && rawTableLabel.trim()
        ? rawTableLabel.trim().slice(0, 60)
        : null;

    return this.executeGuestUpdate(
      userId,
      role,
      guestId,
      'table_label = $1::text',
      [cleaned],
    );
  }

  async updateCheckinManual(
    userId: string,
    role: UserRole,
    guestId: string,
    checkedIn: boolean,
    rawPax?: unknown,
  ): Promise<GuestRow> {
    const parsedPax = Number(rawPax);
    const paxCount = checkedIn
      ? Math.max(
          1,
          Math.min(20, Number.isFinite(parsedPax) ? Math.round(parsedPax) : 1),
        )
      : 0;

    return this.executeGuestUpdate(
      userId,
      role,
      guestId,
      'checked_in_at = CASE WHEN $1::boolean THEN COALESCE(g.checked_in_at, now()) ELSE NULL END, checked_in_count = $2::integer',
      [checkedIn, paxCount],
    );
  }

  private pinsMatch(providedPin: string, storedPin: string): boolean {
    const a = crypto.createHash('sha256').update(providedPin).digest();
    const b = crypto.createHash('sha256').update(storedPin).digest();
    return crypto.timingSafeEqual(a, b);
  }

  private async resolveCheckinInvitationAccess(
    authInput: { invitationId?: unknown; slug?: unknown; pin?: unknown },
    cookies: Record<string, unknown> = {},
  ): Promise<{
    id: string;
    user_id: string;
    slug: string;
    title: string;
    groom_name: string;
    bride_name: string;
    event_date: string;
    location: string;
    content: InvitationContent;
  }> {
    if (!this.db.isConfigured()) {
      throw new InternalServerErrorException(
        'DATABASE_URL belum dikonfigurasi.',
      );
    }

    const rawSession = cookies?.[SESSION_COOKIE_NAME];
    const sessionUser =
      typeof rawSession === 'string' && rawSession
        ? this.authService.verifySessionToken(rawSession)
        : null;

    const invitationId =
      typeof authInput.invitationId === 'string'
        ? authInput.invitationId.trim()
        : '';
    const slug =
      typeof authInput.slug === 'string'
        ? authInput.slug.trim().toLowerCase()
        : '';
    const pin = typeof authInput.pin === 'string' ? authInput.pin.trim() : '';

    if (invitationId && !UUID_PATTERN.test(invitationId)) {
      throw new BadRequestException('invitationId tidak valid.');
    }
    if (!invitationId && !slug) {
      throw new BadRequestException('Slug atau invitationId wajib diisi.');
    }

    const { rows } = await this.db.query<{
      id: string;
      user_id: string;
      slug: string;
      title: string;
      groom_name: string;
      bride_name: string;
      event_date: string;
      location: string;
      content: InvitationContent;
    }>(
      invitationId
        ? `SELECT id, user_id, slug, title, groom_name, bride_name, event_date, location, content
           FROM invitations WHERE id = $1::uuid LIMIT 1`
        : `SELECT id, user_id, slug, title, groom_name, bride_name, event_date, location, content
           FROM invitations WHERE lower(slug) = $1 LIMIT 1`,
      [invitationId || slug],
    );

    const invitation = rows[0];
    if (!invitation) {
      throw new NotFoundException('Undangan tidak ditemukan.');
    }

    const isOwnerOrAdmin = Boolean(
      sessionUser &&
      (sessionUser.role === 'admin' || sessionUser.id === invitation.user_id),
    );
    if (isOwnerOrAdmin) {
      return invitation;
    }

    const expectedPin = invitation.content?.checkin?.woPin?.trim() ?? '';
    if (!expectedPin || !pin || !this.pinsMatch(pin, expectedPin)) {
      throw new UnauthorizedException(
        'Akses ditolak. Masukkan PIN Resepsionis (WO) yang valid atau masuk sebagai pemilik undangan.',
      );
    }

    return invitation;
  }

  private async computeVenueStats(invitationId: string): Promise<{
    totalInvited: number;
    checkedInGuests: number;
    totalPaxArrived: number;
    guests: GuestRow[];
    recentArrivals: GuestRow[];
  }> {
    const { rows } = await this.db.query<GuestRow>(
      `SELECT ${GUEST_RETURNING_COLS}
       FROM guests
       WHERE invitation_id = $1::uuid
       ORDER BY checked_in_at DESC NULLS LAST, created_at DESC`,
      [invitationId],
    );

    const recentArrivals = rows
      .filter((g) => Boolean(g.checked_in_at))
      .slice(0, 15);
    const checkedInGuests = rows.filter((g) => Boolean(g.checked_in_at)).length;
    const totalPaxArrived = rows.reduce(
      (sum, g) =>
        sum + (g.checked_in_at ? Math.max(1, g.checked_in_count || 1) : 0),
      0,
    );

    return {
      totalInvited: rows.length,
      checkedInGuests,
      totalPaxArrived,
      guests: rows,
      recentArrivals,
    };
  }

  async getCheckinStats(
    authInput: { invitationId?: unknown; slug?: unknown; pin?: unknown },
    cookies: Record<string, unknown> = {},
  ): Promise<CheckinStatsResponse> {
    const invitation = await this.resolveCheckinInvitationAccess(
      authInput,
      cookies,
    );
    const computed = await this.computeVenueStats(invitation.id);

    return {
      invitation: {
        id: invitation.id,
        slug: invitation.slug,
        title: invitation.title,
        groom_name: invitation.groom_name,
        bride_name: invitation.bride_name,
        event_date: invitation.event_date,
        location: invitation.location,
      },
      stats: {
        totalInvited: computed.totalInvited,
        checkedInGuests: computed.checkedInGuests,
        totalPaxArrived: computed.totalPaxArrived,
      },
      recentArrivals: computed.recentArrivals,
      guests: computed.guests,
    };
  }

  async processCheckinScan(
    body: {
      invitationId?: unknown;
      slug?: unknown;
      pin?: unknown;
      payload?: unknown;
      paxCount?: unknown;
      confirmDuplicate?: unknown;
    },
    cookies: Record<string, unknown> = {},
  ): Promise<CheckinScanResult> {
    const invitation = await this.resolveCheckinInvitationAccess(body, cookies);
    const rawPayload =
      typeof body?.payload === 'string' ? body.payload.trim() : '';

    const buildStatsOnly = async () => {
      const s = await this.computeVenueStats(invitation.id);
      return {
        totalInvited: s.totalInvited,
        checkedInGuests: s.checkedInGuests,
        totalPaxArrived: s.totalPaxArrived,
      };
    };

    if (!rawPayload) {
      return {
        status: 'invalid',
        message: 'Kode QR atau kode tamu kosong.',
        stats: await buildStatsOnly(),
      };
    }

    let targetGuestCode = rawPayload;
    if (rawPayload.startsWith('fgqr1.')) {
      const verified = this.authService.verifyQrTicketToken(rawPayload);
      if (!verified) {
        return {
          status: 'invalid',
          message: 'Tanda tangan QR tidak valid atau tiket telah dimodifikasi.',
          stats: await buildStatsOnly(),
        };
      }
      if (verified.invitationId !== invitation.id) {
        return {
          status: 'wrong_event',
          message: 'Tiket QR ini terdaftar untuk acara undangan lain.',
          stats: await buildStatsOnly(),
        };
      }
      targetGuestCode = verified.guestCode;
    }

    const { rows } = await this.db.query<GuestRow>(
      `SELECT ${GUEST_RETURNING_COLS}
       FROM guests
       WHERE invitation_id = $1::uuid AND lower(guest_code) = lower($2)
       LIMIT 1`,
      [invitation.id, targetGuestCode],
    );

    const guest = rows[0];
    if (!guest) {
      return {
        status: 'invalid',
        message: 'Tamu tidak terdaftar pada undangan ini.',
        stats: await buildStatsOnly(),
      };
    }

    if (guest.checked_in_at && body?.confirmDuplicate !== true) {
      return {
        status: 'already_checked_in',
        message: `${guest.guest_name} sudah check-in sebelumnya (${guest.checked_in_count || 1} tamu).`,
        guest,
        stats: await buildStatsOnly(),
      };
    }

    const parsedPax = Number(body?.paxCount);
    const nextPax = Math.max(
      1,
      Math.min(20, Number.isFinite(parsedPax) ? Math.round(parsedPax) : 1),
    );

    const updatedRes = await this.db.query<GuestRow>(
      `UPDATE guests
       SET checked_in_at = COALESCE(checked_in_at, now()),
           checked_in_count = $1::integer
       WHERE id = $2::uuid
       RETURNING ${GUEST_RETURNING_COLS}`,
      [nextPax, guest.id],
    );

    const updatedGuest = updatedRes.rows[0] ?? guest;
    return {
      status: 'checked_in',
      message: `Selamat datang, ${updatedGuest.guest_name} (${updatedGuest.checked_in_count} tamu tercatat hadir).`,
      guest: updatedGuest,
      stats: await buildStatsOnly(),
    };
  }

  async updateMaxPax(
    userId: string,
    role: UserRole,
    guestId: string,
    rawMaxPax: unknown,
  ): Promise<GuestRow> {
    if (!this.db.isConfigured()) {
      throw new InternalServerErrorException(
        'DATABASE_URL belum dikonfigurasi.',
      );
    }

    let nextMaxPax: number | null = null;
    if (rawMaxPax !== null && rawMaxPax !== undefined && rawMaxPax !== '') {
      const parsed = Number(rawMaxPax);
      if (!Number.isFinite(parsed) || parsed < 1 || parsed > 20) {
        throw new BadRequestException(
          'Kuota tamu (max_pax) harus antara 1 sampai 20.',
        );
      }
      nextMaxPax = Math.round(parsed);
    }

    const result =
      role === 'admin'
        ? await this.db.query<GuestRow>(
            `UPDATE guests
             SET max_pax = $1::integer
             WHERE id = $2::uuid
             RETURNING ${GUEST_RETURNING_COLS}`,
            [nextMaxPax, guestId],
          )
        : await this.db.query<GuestRow>(
            `UPDATE guests g
             SET max_pax = $1::integer
             FROM invitations i
             WHERE g.id = $2::uuid AND g.invitation_id = i.id AND i.user_id = $3::uuid
             RETURNING ${GUEST_RETURNING_ALIASED}`,
            [nextMaxPax, guestId, userId],
          );

    if (result.rows.length === 0) {
      throw new NotFoundException('Data tamu tidak ditemukan.');
    }

    return result.rows[0];
  }

  async getAnalytics(
    userId: string,
    role: UserRole,
    invitationId: string,
  ): Promise<InvitationAnalyticsResponse> {
    if (!this.db.isConfigured()) {
      throw new InternalServerErrorException(
        'DATABASE_URL belum dikonfigurasi.',
      );
    }

    const trimmedId = invitationId.trim();
    if (!trimmedId) {
      throw new BadRequestException('invitationId wajib diisi.');
    }

    await this.assertOwnership(trimmedId, userId, role);

    const [guestStatsRes, rsvpStatsRes, totalViewsRes, dailyViewsRes] =
      await Promise.all([
        this.db.query<{ invited_count: number; opened_count: number }>(
          `SELECT COUNT(*)::int AS invited_count,
                  COUNT(*) FILTER (WHERE open_count > 0 OR first_opened_at IS NOT NULL)::int AS opened_count
           FROM guests
           WHERE invitation_id = $1::uuid`,
          [trimmedId],
        ),
        this.db.query<{ rsvp_confirmed_count: number }>(
          `SELECT COUNT(*) FILTER (WHERE attendance = 'hadir')::int AS rsvp_confirmed_count
           FROM rsvps
           WHERE invitation_id = $1::uuid`,
          [trimmedId],
        ),
        this.db.query<{ total_views: number }>(
          `SELECT COALESCE(SUM(total_views), 0)::int AS total_views
           FROM invitation_views
           WHERE invitation_id = $1::uuid`,
          [trimmedId],
        ),
        this.db.query<{
          date: string;
          total_views: number;
          unique_guest_opens: number;
        }>(
          `WITH days AS (
             SELECT generate_series(
               CURRENT_DATE - INTERVAL '13 days',
               CURRENT_DATE,
               INTERVAL '1 day'
             )::date AS day
           )
           SELECT to_char(d.day, 'YYYY-MM-DD') AS date,
                  COALESCE(v.total_views, 0)::int AS total_views,
                  COALESCE(v.unique_guest_opens, 0)::int AS unique_guest_opens
           FROM days d
           LEFT JOIN invitation_views v
             ON v.invitation_id = $1::uuid AND v.view_date = d.day
           ORDER BY d.day ASC`,
          [trimmedId],
        ),
      ]);

    return {
      funnel: {
        invitedCount: guestStatsRes.rows[0]?.invited_count ?? 0,
        openedCount: guestStatsRes.rows[0]?.opened_count ?? 0,
        rsvpConfirmedCount: rsvpStatsRes.rows[0]?.rsvp_confirmed_count ?? 0,
        totalViews: totalViewsRes.rows[0]?.total_views ?? 0,
      },
      dailyViews: dailyViewsRes.rows.map((row) => ({
        date: row.date,
        totalViews: row.total_views,
        uniqueGuestOpens: row.unique_guest_opens,
      })),
    };
  }
}
