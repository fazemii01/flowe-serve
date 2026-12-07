import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import fs from 'fs';
import path from 'path';
import type { UserRole } from '../auth/auth.service';
import { DatabaseService } from '../database/database.service';

export interface CreateRsvpInput {
  name?: unknown;
  attendance?: unknown;
  guests?: unknown;
  message?: unknown;
  invitation_id?: unknown;
  guest_code?: unknown;
  guestCode?: unknown;
  website?: unknown;
}

export interface DbRsvpRow {
  id: string;
  name: string;
  attendance: string;
  guests: number;
  message: string | null;
  created_at: string;
}

export interface FileRsvpRecord {
  id: number;
  name: string;
  attendance: string;
  guests: number;
  message: string;
  createdAt: string;
}

export interface RsvpSummaryResult {
  total: number;
  hadir?: number;
  tidak?: number;
  data: Array<DbRsvpRow | FileRsvpRecord>;
}

export interface RsvpManageResult {
  total: number;
  hadir: number;
  tidak: number;
  mungkin: number;
  totalGuests: number;
  data: DbRsvpRow[];
}

@Injectable()
export class RsvpService {
  private readonly dataFile = path.join(process.cwd(), 'data', 'rsvp.json');

  constructor(private readonly db: DatabaseService) {}

  private ensureDataDir(): void {
    const dir = path.dirname(this.dataFile);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    if (!fs.existsSync(this.dataFile)) fs.writeFileSync(this.dataFile, '[]');
  }

  private readFileRsvps(): FileRsvpRecord[] {
    this.ensureDataDir();
    return JSON.parse(
      fs.readFileSync(this.dataFile, 'utf-8'),
    ) as FileRsvpRecord[];
  }

  async create(
    input: CreateRsvpInput,
  ): Promise<{ success: boolean; total?: number }> {
    if (typeof input?.website === 'string' && input.website.trim().length > 0) {
      return { success: true };
    }

    const name = typeof input?.name === 'string' ? input.name.trim() : '';
    if (!name) {
      throw new BadRequestException('Nama wajib diisi');
    }

    const invitationId =
      typeof input?.invitation_id === 'string'
        ? input.invitation_id.trim()
        : '';
    const rawAttendance =
      typeof input?.attendance === 'string' && input.attendance.trim()
        ? input.attendance.trim()
        : 'hadir';
    const attendance = ['hadir', 'tidak', 'mungkin'].includes(rawAttendance)
      ? rawAttendance
      : 'hadir';
    const parsedGuests = Math.max(
      1,
      parseInt(
        typeof input?.guests === 'string' || typeof input?.guests === 'number'
          ? String(input.guests)
          : '1',
        10,
      ) || 1,
    );
    const message =
      typeof input?.message === 'string' ? input.message.trim() : '';
    const guestCode =
      typeof input?.guestCode === 'string'
        ? input.guestCode.trim()
        : typeof input?.guest_code === 'string'
          ? input.guest_code.trim()
          : '';

    if (invitationId && this.db.isConfigured()) {
      if (guestCode) {
        const guestRes = await this.db.query<{ max_pax: number | null }>(
          `SELECT max_pax
           FROM guests
           WHERE invitation_id = $1::uuid AND guest_code = $2
           LIMIT 1`,
          [invitationId, guestCode],
        );
        const maxPax = guestRes.rows[0]?.max_pax;
        if (typeof maxPax === 'number' && parsedGuests > maxPax) {
          throw new BadRequestException(
            `Kuota maksimal untuk undangan Anda adalah ${maxPax} tamu.`,
          );
        }
      }

      await this.db.query(
        `INSERT INTO rsvps (invitation_id, name, attendance, guests, message)
         VALUES ($1, $2, $3, $4, $5)`,
        [invitationId, name, attendance, parsedGuests, message || null],
      );
      return { success: true };
    }

    const rsvps = this.readFileRsvps();
    rsvps.push({
      id: Date.now(),
      name,
      attendance,
      guests: parsedGuests,
      message,
      createdAt: new Date().toISOString(),
    });
    fs.writeFileSync(this.dataFile, JSON.stringify(rsvps, null, 2));
    return { success: true, total: rsvps.length };
  }

  async manageSummary(
    userId: string,
    role: UserRole,
    invitationId: string,
  ): Promise<RsvpManageResult> {
    const trimmedId = invitationId.trim();
    if (!trimmedId) {
      throw new BadRequestException('invitationId wajib diisi.');
    }
    if (!this.db.isConfigured()) {
      return {
        total: 0,
        hadir: 0,
        tidak: 0,
        mungkin: 0,
        totalGuests: 0,
        data: [],
      };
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

    const { rows } = await this.db.query<DbRsvpRow>(
      `SELECT id, name, attendance, guests, message, created_at
       FROM rsvps
       WHERE invitation_id = $1
       ORDER BY created_at DESC`,
      [trimmedId],
    );

    const hadirRows = rows.filter((r) => r.attendance === 'hadir');
    return {
      total: rows.length,
      hadir: hadirRows.length,
      tidak: rows.filter((r) => r.attendance === 'tidak').length,
      mungkin: rows.filter((r) => r.attendance === 'mungkin').length,
      totalGuests: hadirRows.reduce((sum, r) => sum + (r.guests || 1), 0),
      data: rows,
    };
  }

  async summary(invitationId?: string): Promise<RsvpSummaryResult> {
    try {
      const trimmedId = invitationId?.trim() ?? '';
      if (trimmedId && this.db.isConfigured()) {
        const { rows } = await this.db.query<DbRsvpRow>(
          `SELECT id, name, attendance, guests, message, created_at
           FROM rsvps
           WHERE invitation_id = $1
           ORDER BY created_at DESC`,
          [trimmedId],
        );

        return {
          total: rows.length,
          hadir: rows.filter((r) => r.attendance === 'hadir').length,
          tidak: rows.filter((r) => r.attendance === 'tidak').length,
          data: rows,
        };
      }

      const rsvps = this.readFileRsvps();
      return {
        total: rsvps.length,
        hadir: rsvps.filter((r) => r.attendance === 'hadir').length,
        tidak: rsvps.filter((r) => r.attendance === 'tidak').length,
        data: rsvps,
      };
    } catch {
      return { total: 0, data: [] };
    }
  }
}
