import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import type { UserRole } from '../auth/auth.service';
import { DatabaseService } from '../database/database.service';

export interface GuestRow {
  id: string;
  guest_name: string;
  whatsapp: string | null;
  category: string;
  guest_code: string;
}

export interface IncomingGuestInput {
  guest_name?: unknown;
  whatsapp?: unknown;
  category?: unknown;
  guest_code?: unknown;
}

@Injectable()
export class GuestsService {
  constructor(private readonly db: DatabaseService) {}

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
      `SELECT id, guest_name, whatsapp, category, guest_code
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
}
