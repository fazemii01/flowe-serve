import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { ALLOWED_TEMPLATE_IDS } from '../admin/admin.service';
import type { UserRole } from '../auth/auth.service';
import { DatabaseService } from '../database/database.service';
import {
  sanitizeInvitationContent,
  type InvitationContent,
} from './invitation-content';

export interface InvitationRow {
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
  content: InvitationContent;
  plan_tier: 'trial' | 'silver' | 'gold' | 'platinum';
  expires_at: string | null;
}

export interface UpdateInvitationInput {
  id?: unknown;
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
  content?: unknown;
}

function asText(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

@Injectable()
export class InvitationsService {
  constructor(private readonly db: DatabaseService) {}

  async findAllForUser(userId: string): Promise<InvitationRow[]> {
    if (!this.db.isConfigured()) {
      throw new InternalServerErrorException(
        'DATABASE_URL belum dikonfigurasi.',
      );
    }

    const { rows } = await this.db.query<InvitationRow>(
      `SELECT id, user_id, slug, title, template_id, theme_preset, status,
              groom_name, groom_full_name, bride_name, bride_full_name,
              event_date, event_time, location, maps_url, music_url, hashtag, footer_text, content,
              plan_tier, expires_at
       FROM invitations
       WHERE user_id = $1
       ORDER BY created_at ASC`,
      [userId],
    );

    return rows;
  }

  async updateForUser(
    userId: string,
    role: UserRole,
    input: UpdateInvitationInput,
  ): Promise<InvitationRow> {
    if (!this.db.isConfigured()) {
      throw new InternalServerErrorException(
        'DATABASE_URL belum dikonfigurasi.',
      );
    }

    const id = typeof input?.id === 'string' ? input.id.trim() : '';
    if (!id) {
      throw new BadRequestException('ID undangan wajib diisi.');
    }

    const whereClause =
      role === 'admin' ? 'WHERE id = $1' : 'WHERE id = $1 AND user_id = $2';
    const lookupParams = role === 'admin' ? [id] : [id, userId];

    const { rows: existingRows } = await this.db.query<InvitationRow>(
      `SELECT id, user_id, slug, title, template_id, theme_preset, status,
              groom_name, groom_full_name, bride_name, bride_full_name,
              event_date, event_time, location, maps_url, music_url, hashtag, footer_text, content,
              plan_tier, expires_at
       FROM invitations ${whereClause} LIMIT 1`,
      lookupParams,
    );

    const current = existingRows[0];
    if (!current) {
      throw new NotFoundException('Undangan tidak ditemukan.');
    }

    const nextTemplate =
      input.template_id !== undefined
        ? asText(input.template_id).trim()
        : current.template_id;
    if (
      !ALLOWED_TEMPLATE_IDS.includes(
        nextTemplate as (typeof ALLOWED_TEMPLATE_IDS)[number],
      )
    ) {
      throw new BadRequestException('Template tidak valid.');
    }

    const nextStatus =
      input.status !== undefined ? asText(input.status).trim() : current.status;
    if (!['draft', 'published'].includes(nextStatus)) {
      throw new BadRequestException(
        'Status undangan hanya boleh draft atau published.',
      );
    }

    if (role !== 'admin' && nextStatus === 'published') {
      if (current.plan_tier === 'trial') {
        throw new BadRequestException(
          'Paket Trial hanya untuk pratinjau draft. Pilih dan aktifkan paket untuk mempublikasikan undangan.',
        );
      }
      if (
        current.expires_at &&
        new Date(current.expires_at).getTime() < Date.now()
      ) {
        throw new BadRequestException(
          'Masa aktif paket undangan telah berakhir. Perpanjang paket untuk mempublikasikan kembali.',
        );
      }
    }

    const nextTheme =
      input.theme_preset !== undefined
        ? asText(input.theme_preset).trim() || current.theme_preset
        : current.theme_preset;

    const nextContent =
      input.content !== undefined
        ? sanitizeInvitationContent(input.content)
        : (current.content ?? {});

    if (
      role !== 'admin' &&
      nextContent.branding?.hidePoweredBy &&
      current.plan_tier !== 'platinum'
    ) {
      throw new BadRequestException(
        'Fitur White-Label hanya tersedia pada paket Platinum.',
      );
    }

    const { rows: updatedRows } = await this.db.query<InvitationRow>(
      `UPDATE invitations
       SET template_id = $1,
           theme_preset = $2,
           status = $3,
           groom_name = $4,
           groom_full_name = $5,
           bride_name = $6,
           bride_full_name = $7,
           event_date = $8,
           event_time = $9,
           location = $10,
           maps_url = $11,
           music_url = $12,
           hashtag = $13,
           footer_text = $14,
           content = $15::jsonb,
           updated_at = now()
       WHERE id = $16
       RETURNING id, user_id, slug, title, template_id, theme_preset, status,
                 groom_name, groom_full_name, bride_name, bride_full_name,
                 event_date, event_time, location, maps_url, music_url, hashtag, footer_text, content,
                 plan_tier, expires_at`,
      [
        nextTemplate,
        nextTheme,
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
        JSON.stringify(nextContent),
        id,
      ],
    );

    return updatedRows[0];
  }
}
