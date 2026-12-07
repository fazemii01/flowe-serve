import {
  BadRequestException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { UserRole } from '../auth/auth.service';
import { DatabaseService } from '../database/database.service';

export interface GuestMessageRow {
  id: string;
  invitation_id: string;
  name: string;
  message: string;
  is_visible: boolean;
  created_at: string;
}

export interface CreateGuestMessageInput {
  invitation_id?: unknown;
  name?: unknown;
  message?: unknown;
  website?: unknown;
}

@Injectable()
export class GuestbookService {
  constructor(private readonly db: DatabaseService) {}

  async listVisible(invitationId: string): Promise<GuestMessageRow[]> {
    const trimmedId = invitationId.trim();
    if (!trimmedId || !this.db.isConfigured()) {
      return [];
    }

    const { rows } = await this.db.query<GuestMessageRow>(
      `SELECT id, invitation_id, name, message, is_visible, created_at
       FROM guest_messages
       WHERE invitation_id = $1 AND is_visible = true
       ORDER BY created_at DESC
       LIMIT 100`,
      [trimmedId],
    );

    return rows;
  }

  async listForOwner(
    userId: string,
    role: UserRole,
    invitationId: string,
  ): Promise<GuestMessageRow[]> {
    const trimmedId = invitationId.trim();
    if (!trimmedId || !this.db.isConfigured()) {
      return [];
    }

    if (role !== 'admin') {
      const { rowCount } = await this.db.query(
        'SELECT 1 FROM invitations WHERE id = $1 AND user_id = $2 LIMIT 1',
        [trimmedId, userId],
      );
      if ((rowCount ?? 0) === 0) {
        throw new NotFoundException('Undangan tidak ditemukan.');
      }
    }

    const { rows } = await this.db.query<GuestMessageRow>(
      `SELECT id, invitation_id, name, message, is_visible, created_at
       FROM guest_messages
       WHERE invitation_id = $1
       ORDER BY created_at DESC`,
      [trimmedId],
    );
    return rows;
  }

  async setVisibility(
    userId: string,
    role: UserRole,
    messageId: string,
    isVisible: boolean,
  ): Promise<void> {
    if (!this.db.isConfigured()) {
      throw new ServiceUnavailableException('Database belum dikonfigurasi.');
    }

    const result =
      role === 'admin'
        ? await this.db.query(
            'UPDATE guest_messages SET is_visible = $1 WHERE id = $2',
            [isVisible, messageId],
          )
        : await this.db.query(
            `UPDATE guest_messages gm
             SET is_visible = $1
             FROM invitations i
             WHERE gm.id = $2 AND gm.invitation_id = i.id AND i.user_id = $3`,
            [isVisible, messageId, userId],
          );

    if (result.rowCount === 0) {
      throw new NotFoundException('Ucapan tidak ditemukan.');
    }
  }

  async deleteMessage(
    userId: string,
    role: UserRole,
    messageId: string,
  ): Promise<void> {
    if (!this.db.isConfigured()) {
      throw new ServiceUnavailableException('Database belum dikonfigurasi.');
    }

    const result =
      role === 'admin'
        ? await this.db.query('DELETE FROM guest_messages WHERE id = $1', [
            messageId,
          ])
        : await this.db.query(
            `DELETE FROM guest_messages gm
             USING invitations i
             WHERE gm.id = $1 AND gm.invitation_id = i.id AND i.user_id = $2`,
            [messageId, userId],
          );

    if (result.rowCount === 0) {
      throw new NotFoundException('Ucapan tidak ditemukan.');
    }
  }

  async create(input: CreateGuestMessageInput): Promise<GuestMessageRow> {
    const invitationId =
      typeof input?.invitation_id === 'string'
        ? input.invitation_id.trim()
        : '';
    const name = typeof input?.name === 'string' ? input.name.trim() : '';
    const message =
      typeof input?.message === 'string' ? input.message.trim() : '';

    if (!invitationId || !name || !message) {
      throw new BadRequestException('Nama dan ucapan wajib diisi.');
    }

    if (typeof input?.website === 'string' && input.website.trim().length > 0) {
      return {
        id: 'ignored',
        invitation_id: invitationId,
        name,
        message,
        is_visible: true,
        created_at: new Date().toISOString(),
      };
    }

    if (!this.db.isConfigured()) {
      throw new ServiceUnavailableException('Database belum dikonfigurasi.');
    }

    const { rows } = await this.db.query<GuestMessageRow>(
      `INSERT INTO guest_messages (invitation_id, name, message)
       VALUES ($1, $2, $3)
       RETURNING id, invitation_id, name, message, is_visible, created_at`,
      [invitationId, name, message],
    );

    return rows[0];
  }
}
