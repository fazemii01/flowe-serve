import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import type { UserRole } from '../auth/auth.service';
import { DatabaseService } from '../database/database.service';

export const MAX_MEDIA_UPLOAD_BYTES = 5 * 1024 * 1024;
export const MAX_MEDIA_ASSETS_PER_INVITATION = 20;

const ALLOWED_SLOTS = new Set([
  'cover',
  'groom',
  'bride',
  'story',
  'gallery',
  'qris',
  'general',
]);

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export interface UploadMediaInput {
  invitationId?: unknown;
  slot?: unknown;
  mimeType?: unknown;
  dataBase64?: unknown;
}

export interface MediaAssetMeta {
  id: string;
  url: string;
  slot: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
}

interface MediaAssetRow {
  id: string;
  slot: string;
  mime_type: string;
  size_bytes: number;
  created_at: string;
}

interface MediaBinaryRow {
  mime_type: string;
  size_bytes: number;
  data: Buffer;
}

function detectImageMimeType(
  buffer: Buffer,
): 'image/webp' | 'image/jpeg' | 'image/png' | null {
  if (buffer.length < 12) return null;

  // WebP: RIFF....WEBP
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return 'image/png';
  }

  return null;
}

@Injectable()
export class MediaService {
  constructor(private readonly db: DatabaseService) {}

  private ensureDb(): void {
    if (!this.db.isConfigured()) {
      throw new InternalServerErrorException(
        'DATABASE_URL belum dikonfigurasi.',
      );
    }
  }

  private async assertInvitationOwnership(
    invitationId: string,
    userId: string,
    role: UserRole,
  ): Promise<{ id: string; user_id: string }> {
    const querySql =
      role === 'admin'
        ? 'SELECT id, user_id FROM invitations WHERE id = $1 LIMIT 1'
        : 'SELECT id, user_id FROM invitations WHERE id = $1 AND user_id = $2 LIMIT 1';
    const params = role === 'admin' ? [invitationId] : [invitationId, userId];

    const { rows } = await this.db.query<{ id: string; user_id: string }>(
      querySql,
      params,
    );
    const invitation = rows[0];
    if (!invitation) {
      throw new NotFoundException('Undangan tidak ditemukan.');
    }
    return invitation;
  }

  async uploadAsset(
    userId: string,
    role: UserRole,
    input: UploadMediaInput,
  ): Promise<MediaAssetMeta> {
    this.ensureDb();

    const invitationId =
      typeof input?.invitationId === 'string' ? input.invitationId.trim() : '';
    if (!UUID_REGEX.test(invitationId)) {
      throw new BadRequestException('ID undangan tidak valid.');
    }

    const invitation = await this.assertInvitationOwnership(
      invitationId,
      userId,
      role,
    );

    const slotRaw =
      typeof input?.slot === 'string' ? input.slot.trim().toLowerCase() : '';
    const slot = ALLOWED_SLOTS.has(slotRaw) ? slotRaw : 'general';

    const rawBase64 =
      typeof input?.dataBase64 === 'string' ? input.dataBase64.trim() : '';
    if (!rawBase64) {
      throw new BadRequestException('Data gambar wajib disertakan.');
    }

    const strippedBase64 = rawBase64.replace(/^data:[^;]+;base64,/i, '');
    const buffer = Buffer.from(strippedBase64, 'base64');

    if (buffer.length === 0) {
      throw new BadRequestException('File gambar kosong atau tidak valid.');
    }
    if (buffer.length > MAX_MEDIA_UPLOAD_BYTES) {
      throw new BadRequestException('Ukuran gambar maksimal 5 MB.');
    }

    const detectedMime = detectImageMimeType(buffer);
    if (!detectedMime) {
      throw new BadRequestException(
        'Format gambar harus WebP, JPEG, atau PNG yang valid.',
      );
    }

    const countRes = await this.db.query<{ total: string }>(
      'SELECT count(*)::text AS total FROM media_assets WHERE invitation_id = $1',
      [invitation.id],
    );
    const total = Number(countRes.rows[0]?.total ?? 0);
    if (total >= MAX_MEDIA_ASSETS_PER_INVITATION) {
      throw new BadRequestException(
        `Maksimal ${MAX_MEDIA_ASSETS_PER_INVITATION} gambar per undangan telah tercapai.`,
      );
    }

    const { rows } = await this.db.query<MediaAssetRow>(
      `INSERT INTO media_assets (invitation_id, user_id, slot, mime_type, size_bytes, data)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, slot, mime_type, size_bytes, created_at`,
      [
        invitation.id,
        invitation.user_id,
        slot,
        detectedMime,
        buffer.length,
        buffer,
      ],
    );

    const row = rows[0];
    return {
      id: row.id,
      url: `/api/media/${row.id}`,
      slot: row.slot,
      mimeType: row.mime_type,
      sizeBytes: row.size_bytes,
      createdAt: row.created_at,
    };
  }

  async listForInvitation(
    invitationIdRaw: string,
    userId: string,
    role: UserRole,
  ): Promise<MediaAssetMeta[]> {
    this.ensureDb();
    const invitationId = invitationIdRaw.trim();
    if (!UUID_REGEX.test(invitationId)) {
      throw new BadRequestException('ID undangan tidak valid.');
    }

    await this.assertInvitationOwnership(invitationId, userId, role);

    const { rows } = await this.db.query<MediaAssetRow>(
      `SELECT id, slot, mime_type, size_bytes, created_at
       FROM media_assets
       WHERE invitation_id = $1
       ORDER BY created_at DESC`,
      [invitationId],
    );

    return rows.map((row) => ({
      id: row.id,
      url: `/api/media/${row.id}`,
      slot: row.slot,
      mimeType: row.mime_type,
      sizeBytes: row.size_bytes,
      createdAt: row.created_at,
    }));
  }

  async getBinaryAsset(idRaw: string): Promise<MediaBinaryRow> {
    this.ensureDb();
    const id = idRaw.trim();
    if (!UUID_REGEX.test(id)) {
      throw new NotFoundException('Media tidak ditemukan.');
    }

    const { rows } = await this.db.query<MediaBinaryRow>(
      'SELECT mime_type, size_bytes, data FROM media_assets WHERE id = $1 LIMIT 1',
      [id],
    );

    const asset = rows[0];
    if (!asset) {
      throw new NotFoundException('Media tidak ditemukan.');
    }
    return asset;
  }

  async deleteAsset(
    idRaw: string,
    userId: string,
    role: UserRole,
  ): Promise<void> {
    this.ensureDb();
    const id = idRaw.trim();
    if (!UUID_REGEX.test(id)) {
      throw new NotFoundException('Media tidak ditemukan.');
    }

    const sql =
      role === 'admin'
        ? 'DELETE FROM media_assets WHERE id = $1'
        : 'DELETE FROM media_assets WHERE id = $1 AND user_id = $2';
    const params = role === 'admin' ? [id] : [id, userId];

    const result = await this.db.query(sql, params);
    if (result.rowCount === 0) {
      throw new NotFoundException('Media tidak ditemukan.');
    }
  }
}
