import { Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import type { InvitationContent } from '../invitations/invitation-content';

export interface PublicInvitationRow {
  id: string;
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
}

export interface PublicGuestMessage {
  id: string;
  invitation_id: string;
  name: string;
  message: string;
  is_visible: boolean;
  created_at: string;
}

@Injectable()
export class PublicService {
  constructor(private readonly db: DatabaseService) {}

  async getBySlug(slugRaw: string, guestCodeOrName?: string) {
    const slug = slugRaw.trim().toLowerCase();
    if (!slug || !this.db.isConfigured()) {
      throw new NotFoundException('Undangan tidak ditemukan.');
    }

    const { rows } = await this.db.query<PublicInvitationRow>(
      `SELECT id, slug, title, template_id, theme_preset, status,
              groom_name, groom_full_name, bride_name, bride_full_name,
              event_date, event_time, location, maps_url, music_url, hashtag, footer_text, content
       FROM invitations
       WHERE lower(slug) = $1 AND status = 'published'
       LIMIT 1`,
      [slug],
    );

    const invitation = rows[0];
    if (!invitation) {
      throw new NotFoundException(
        'Undangan tidak ditemukan atau belum dipublikasikan.',
      );
    }

    let guestName = '';
    const toParam = guestCodeOrName?.trim() ?? '';
    if (toParam) {
      const guestRes = await this.db.query<{ guest_name: string }>(
        `SELECT guest_name
         FROM guests
         WHERE invitation_id = $1 AND guest_code = $2
         LIMIT 1`,
        [invitation.id, toParam],
      );
      guestName = guestRes.rows[0]?.guest_name ?? toParam;
    }

    const msgRes = await this.db.query<PublicGuestMessage>(
      `SELECT id, invitation_id, name, message, is_visible, created_at
       FROM guest_messages
       WHERE invitation_id = $1 AND is_visible = true
       ORDER BY created_at DESC
       LIMIT 100`,
      [invitation.id],
    );

    return {
      invitation,
      guestName,
      guestMessages: msgRes.rows,
    };
  }
}
