import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import * as crypto from 'crypto';
import type { Request } from 'express';
import { AuthService, SESSION_COOKIE_NAME } from '../auth/auth.service';
import { DatabaseService } from '../database/database.service';
import type { InvitationContent } from '../invitations/invitation-content';

export type PublicAccessStatus =
  'unlocked' | 'needs_claim' | 'locked' | 'invite_required';

export interface PublicInvitationRow {
  id: string;
  user_id?: string;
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
  plan_tier: string;
  content: InvitationContent;
}

export interface PublicGuestMessage {
  id: string;
  invitation_id: string;
  name: string;
  message: string;
  is_visible: boolean;
  created_at: string;
}

interface PublicGuestRow {
  id: string;
  guest_name: string;
  category: string;
  guest_code: string;
  device_token_hash: string | null;
  device_locked_at: string | null;
  device_label: string | null;
  device_lock_override: 'inherit' | 'locked' | 'unlocked';
  checked_in_at: string | null;
  checked_in_count: number;
  table_label: string | null;
  max_pax: number | null;
}

export interface PublicGuestTicket {
  token: string;
  guestName: string;
  category: string;
  guestCode: string;
  tableLabel: string | null;
  checkedInAt: string | null;
  checkedInCount: number;
}

export interface PublicInvitationResponse {
  invitation: Omit<PublicInvitationRow, 'user_id'>;
  guestName: string;
  guestMessages: PublicGuestMessage[];
  accessStatus: PublicAccessStatus;
  lockedDeviceLabel?: string | null;
  lockedAt?: string | null;
  guestTicket?: PublicGuestTicket;
  guestMaxPax?: number | null;
}

export const GUEST_LOCK_COOKIE_PREFIX = 'fg_guest_';
const GUEST_LOCK_COOKIE_TTL_MS = 365 * 24 * 60 * 60 * 1000;

@Injectable()
export class PublicService {
  constructor(
    private readonly db: DatabaseService,
    private readonly authService: AuthService,
  ) {}

  private sha256Hex(raw: string): string {
    return crypto.createHash('sha256').update(raw, 'utf8').digest('hex');
  }

  private hashesMatch(providedToken: string, storedHash: string): boolean {
    const computedHex = this.sha256Hex(providedToken);
    const a = Buffer.from(computedHex, 'utf8');
    const b = Buffer.from(storedHash, 'utf8');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }

  private formatDeviceLabel(userAgentRaw?: string): string {
    const ua = (userAgentRaw ?? '').trim();
    if (!ua) return 'Perangkat Tamu';

    let browser = 'Browser';
    if (ua.includes('Edg/')) browser = 'Edge';
    else if (ua.includes('OPR/') || ua.includes('Opera')) browser = 'Opera';
    else if (ua.includes('Chrome/') || ua.includes('CriOS/'))
      browser = 'Chrome';
    else if (ua.includes('Firefox/') || ua.includes('FxiOS/'))
      browser = 'Firefox';
    else if (ua.includes('Safari/')) browser = 'Safari';

    let os = 'Perangkat';
    if (ua.includes('iPhone') || ua.includes('iPad') || ua.includes('iOS')) {
      os = 'iOS';
    } else if (ua.includes('Android')) {
      os = 'Android';
    } else if (ua.includes('Windows')) {
      os = 'Windows';
    } else if (ua.includes('Mac OS X') || ua.includes('Macintosh')) {
      os = 'macOS';
    } else if (ua.includes('Linux')) {
      os = 'Linux';
    }

    return `${browser} on ${os}`;
  }

  private isGuestLockApplicable(
    invitation: PublicInvitationRow,
    guest: PublicGuestRow | null,
  ): boolean {
    if (!guest) return false;
    if (guest.device_lock_override === 'locked') return true;
    if (guest.device_lock_override === 'unlocked') return false;
    return Boolean(invitation.content?.security?.deviceLockEnabled);
  }

  private stripUserId(
    row: PublicInvitationRow,
  ): Omit<PublicInvitationRow, 'user_id'> {
    const rest = { ...row };
    delete rest.user_id;
    if (rest.content?.checkin) {
      rest.content = {
        ...rest.content,
        checkin: { enabled: rest.content.checkin.enabled },
      };
    }
    return rest;
  }

  private buildGuestTicket(
    invitation: PublicInvitationRow,
    guestRow: PublicGuestRow | null,
  ): PublicGuestTicket | undefined {
    if (!guestRow) return undefined;
    if (invitation.content?.checkin?.enabled === false) return undefined;
    return {
      token: this.authService.createQrTicketToken(
        invitation.id,
        guestRow.guest_code,
      ),
      guestName: guestRow.guest_name,
      category: guestRow.category,
      guestCode: guestRow.guest_code,
      tableLabel: guestRow.table_label ?? null,
      checkedInAt: guestRow.checked_in_at ?? null,
      checkedInCount: guestRow.checked_in_count ?? 0,
    };
  }

  private buildRestrictedInvitation(
    row: PublicInvitationRow,
  ): Omit<PublicInvitationRow, 'user_id'> {
    return {
      id: row.id,
      slug: row.slug,
      title: row.title,
      template_id: row.template_id,
      theme_preset: row.theme_preset,
      status: row.status,
      groom_name: row.groom_name,
      groom_full_name: row.groom_full_name,
      bride_name: row.bride_name,
      bride_full_name: row.bride_full_name,
      event_date: row.event_date,
      event_time: row.event_time,
      location: row.location,
      maps_url: '',
      music_url: '',
      hashtag: row.hashtag,
      footer_text: row.footer_text,
      plan_tier: row.plan_tier,
      content: {
        security: row.content?.security,
      },
    };
  }

  private async loadPublishedInvitation(
    slugRaw: string,
  ): Promise<PublicInvitationRow> {
    const slug = slugRaw.trim().toLowerCase();
    if (!slug || !this.db.isConfigured()) {
      throw new NotFoundException('Undangan tidak ditemukan.');
    }

    const { rows } = await this.db.query<PublicInvitationRow>(
      `SELECT id, user_id, slug, title, template_id, theme_preset, status,
              groom_name, groom_full_name, bride_name, bride_full_name,
              event_date, event_time, location, maps_url, music_url, hashtag, footer_text, plan_tier, content
       FROM invitations
       WHERE lower(slug) = $1
         AND status = 'published'
         AND (expires_at IS NULL OR expires_at > now())
       LIMIT 1`,
      [slug],
    );

    const invitation = rows[0];
    if (!invitation) {
      throw new NotFoundException(
        'Undangan tidak ditemukan atau belum dipublikasikan.',
      );
    }
    return invitation;
  }

  private async loadGuestMessages(
    invitationId: string,
  ): Promise<PublicGuestMessage[]> {
    const msgRes = await this.db.query<PublicGuestMessage>(
      `SELECT id, invitation_id, name, message, is_visible, created_at
       FROM guest_messages
       WHERE invitation_id = $1 AND is_visible = true
       ORDER BY created_at DESC
       LIMIT 100`,
      [invitationId],
    );
    return msgRes.rows;
  }

  private async findGuestByCode(
    invitationId: string,
    toParam: string,
  ): Promise<PublicGuestRow | null> {
    if (!toParam) return null;
    const guestRes = await this.db.query<PublicGuestRow>(
      `SELECT id, guest_name, category, guest_code, device_token_hash, device_locked_at,
              device_label, device_lock_override, checked_in_at, checked_in_count, table_label, max_pax
       FROM guests
       WHERE invitation_id = $1 AND guest_code = $2
       LIMIT 1`,
      [invitationId, toParam],
    );
    return guestRes.rows[0] ?? null;
  }

  async getBySlug(
    slugRaw: string,
    guestCodeOrName?: string,
    cookies: Record<string, unknown> = {},
  ): Promise<PublicInvitationResponse> {
    const invitation = await this.loadPublishedInvitation(slugRaw);
    const toParam = guestCodeOrName?.trim() ?? '';
    const guestRow = await this.findGuestByCode(invitation.id, toParam);
    const guestName = guestRow?.guest_name ?? toParam;

    const rawSession = cookies?.[SESSION_COOKIE_NAME];
    const sessionUser =
      typeof rawSession === 'string' && rawSession
        ? this.authService.verifySessionToken(rawSession)
        : null;
    const isOwnerOrAdmin = Boolean(
      sessionUser &&
      (sessionUser.role === 'admin' || sessionUser.id === invitation.user_id),
    );

    if (!isOwnerOrAdmin) {
      if (invitation.content?.security?.requireGuestCode && !guestRow) {
        return {
          invitation: this.buildRestrictedInvitation(invitation),
          guestName,
          guestMessages: [],
          accessStatus: 'invite_required',
        };
      }

      if (this.isGuestLockApplicable(invitation, guestRow) && guestRow) {
        const cookieName = `${GUEST_LOCK_COOKIE_PREFIX}${guestRow.id}`;
        const rawDeviceCookie = cookies?.[cookieName];
        const cookieToken =
          typeof rawDeviceCookie === 'string' ? rawDeviceCookie : '';

        if (!guestRow.device_token_hash) {
          const guestMessages = await this.loadGuestMessages(invitation.id);
          return {
            invitation: this.stripUserId(invitation),
            guestName,
            guestMessages,
            accessStatus: 'needs_claim',
            guestTicket: this.buildGuestTicket(invitation, guestRow),
            guestMaxPax: guestRow.max_pax ?? null,
          };
        }

        if (
          !cookieToken ||
          !this.hashesMatch(cookieToken, guestRow.device_token_hash)
        ) {
          return {
            invitation: this.buildRestrictedInvitation(invitation),
            guestName,
            guestMessages: [],
            accessStatus: 'locked',
            lockedDeviceLabel: guestRow.device_label ?? null,
            lockedAt: guestRow.device_locked_at ?? null,
          };
        }
      }
    }

    const guestMessages = await this.loadGuestMessages(invitation.id);

    return {
      invitation: this.stripUserId(invitation),
      guestName,
      guestMessages,
      accessStatus: 'unlocked',
      lockedDeviceLabel: guestRow?.device_label ?? null,
      lockedAt: guestRow?.device_locked_at ?? null,
      guestTicket: this.buildGuestTicket(invitation, guestRow),
      guestMaxPax: guestRow?.max_pax ?? null,
    };
  }

  async claimDeviceLock(
    slugRaw: string,
    guestCodeRaw: string,
    req: Request,
  ): Promise<{
    cookie?: { name: string; value: string; maxAge: number };
    response: PublicInvitationResponse;
  }> {
    const guestCode = guestCodeRaw.trim();
    if (!guestCode) {
      throw new BadRequestException('Kode tamu wajib diisi.');
    }

    const invitation = await this.loadPublishedInvitation(slugRaw);
    const guestRow = await this.findGuestByCode(invitation.id, guestCode);
    if (!guestRow) {
      throw new NotFoundException('Tamu tidak ditemukan pada undangan ini.');
    }

    const lockApplies = this.isGuestLockApplicable(invitation, guestRow);
    const cookies = (req.cookies as Record<string, unknown> | undefined) ?? {};
    const cookieName = `${GUEST_LOCK_COOKIE_PREFIX}${guestRow.id}`;
    const existingCookie =
      typeof cookies[cookieName] === 'string' ? cookies[cookieName] : '';

    if (!lockApplies) {
      const guestMessages = await this.loadGuestMessages(invitation.id);
      return {
        response: {
          invitation: this.stripUserId(invitation),
          guestName: guestRow.guest_name,
          guestMessages,
          accessStatus: 'unlocked',
          guestTicket: this.buildGuestTicket(invitation, guestRow),
        },
      };
    }

    if (
      guestRow.device_token_hash &&
      existingCookie &&
      this.hashesMatch(existingCookie, guestRow.device_token_hash)
    ) {
      const guestMessages = await this.loadGuestMessages(invitation.id);
      return {
        response: {
          invitation: this.stripUserId(invitation),
          guestName: guestRow.guest_name,
          guestMessages,
          accessStatus: 'unlocked',
          lockedDeviceLabel: guestRow.device_label ?? null,
          lockedAt: guestRow.device_locked_at ?? null,
          guestTicket: this.buildGuestTicket(invitation, guestRow),
        },
      };
    }

    const rawToken = crypto.randomBytes(32).toString('base64url');
    const tokenHash = this.sha256Hex(rawToken);
    const deviceLabel = this.formatDeviceLabel(req.headers['user-agent']);

    const { rows } = await this.db.query<{
      id: string;
      guest_name: string;
      device_locked_at: string | null;
      device_label: string | null;
    }>(
      `UPDATE guests
       SET device_token_hash = $1,
           device_locked_at = now(),
           device_label = $2
       WHERE id = $3::uuid
         AND invitation_id = $4::uuid
         AND device_token_hash IS NULL
       RETURNING id, guest_name, device_locked_at, device_label`,
      [tokenHash, deviceLabel, guestRow.id, invitation.id],
    );

    if (rows.length === 0) {
      throw new ConflictException(
        'Undangan ini sudah terkunci di perangkat lain.',
      );
    }

    const updated = rows[0];
    const guestMessages = await this.loadGuestMessages(invitation.id);

    return {
      cookie: {
        name: cookieName,
        value: rawToken,
        maxAge: GUEST_LOCK_COOKIE_TTL_MS,
      },
      response: {
        invitation: this.stripUserId(invitation),
        guestName: updated.guest_name,
        guestMessages,
        accessStatus: 'unlocked',
        lockedDeviceLabel: updated.device_label ?? null,
        lockedAt: updated.device_locked_at ?? null,
        guestTicket: this.buildGuestTicket(invitation, guestRow),
        guestMaxPax: guestRow.max_pax ?? null,
      },
    };
  }

  async trackOpen(
    slugRaw: string,
    guestCodeRaw: string,
    req: Request,
  ): Promise<{ ok: boolean; counted: boolean }> {
    if (!this.db.isConfigured()) {
      return { ok: false, counted: false };
    }

    const ua = String(req.headers['user-agent'] ?? '');
    if (
      /whatsapp|telegrambot|facebookexternalhit|facebot|slackbot|twitterbot|discordbot|linkedinbot|pinterest|googlebot|bingbot|crawler|spider|preview/i.test(
        ua,
      )
    ) {
      return { ok: true, counted: false };
    }

    const slug = slugRaw.trim();
    if (!slug) {
      return { ok: true, counted: false };
    }

    const invRes = await this.db.query<{
      id: string;
      user_id: string;
      status: string;
    }>(
      `SELECT id, user_id, status
       FROM invitations
       WHERE LOWER(slug) = LOWER($1)
       LIMIT 1`,
      [slug],
    );
    const inv = invRes.rows[0];
    if (!inv || inv.status !== 'published') {
      return { ok: true, counted: false };
    }

    const cookies = (req.cookies as Record<string, unknown> | undefined) ?? {};
    const rawSession = cookies[SESSION_COOKIE_NAME];
    const sessionUser =
      typeof rawSession === 'string' && rawSession
        ? this.authService.verifySessionToken(rawSession)
        : null;
    if (
      sessionUser &&
      (sessionUser.role === 'admin' || sessionUser.id === inv.user_id)
    ) {
      return { ok: true, counted: false };
    }

    const guestCode = guestCodeRaw.trim();

    await this.db.transaction(async (client) => {
      let isFirstGuestOpen = false;
      if (guestCode) {
        const guestUpd = await client.query<{ was_unopened: boolean }>(
          `WITH prev AS (
             SELECT id, first_opened_at IS NULL AS was_unopened
             FROM guests
             WHERE invitation_id = $1::uuid AND guest_code = $2
             LIMIT 1
           ),
           upd AS (
             UPDATE guests g
             SET first_opened_at = COALESCE(g.first_opened_at, now()),
                 last_opened_at = now(),
                 open_count = g.open_count + 1
             FROM prev
             WHERE g.id = prev.id
             RETURNING prev.was_unopened
           )
           SELECT was_unopened FROM upd`,
          [inv.id, guestCode],
        );
        isFirstGuestOpen = Boolean(guestUpd.rows[0]?.was_unopened);
      }

      await client.query(
        `INSERT INTO invitation_views (invitation_id, view_date, total_views, unique_guest_opens)
         VALUES ($1::uuid, CURRENT_DATE, 1, $2)
         ON CONFLICT (invitation_id, view_date)
         DO UPDATE SET
           total_views = invitation_views.total_views + 1,
           unique_guest_opens = invitation_views.unique_guest_opens + EXCLUDED.unique_guest_opens`,
        [inv.id, isFirstGuestOpen ? 1 : 0],
      );
    });

    return { ok: true, counted: true };
  }
}
