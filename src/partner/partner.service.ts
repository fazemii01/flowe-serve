import {
  BadRequestException,
  ConflictException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { DatabaseService } from '../database/database.service';

export interface PartnerInvitationInput {
  slug?: unknown;
  title?: unknown;
  template_id?: unknown;
  theme_preset?: unknown;
  groom_name?: unknown;
  bride_name?: unknown;
  event_date?: unknown;
  event_time?: unknown;
  location?: unknown;
}

const ALLOWED_TEMPLATES = [
  'royal-heirloom',
  'sumi-vows',
  'polaroid-doodle',
] as const;

function normalizeSlug(raw: string): string {
  return raw
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

@Injectable()
export class PartnerService {
  constructor(private readonly db: DatabaseService) {}

  async getOverview(userId: string) {
    if (!this.db.isConfigured()) {
      throw new InternalServerErrorException(
        'DATABASE_URL belum dikonfigurasi.',
      );
    }

    const [userRes, invRes] = await Promise.all([
      this.db.query<{ partner_credits: number }>(
        'SELECT partner_credits FROM users WHERE id = $1::uuid LIMIT 1',
        [userId],
      ),
      this.db.query<{
        id: string;
        slug: string;
        title: string;
        template_id: string;
        theme_preset: string;
        status: string;
        plan_tier: string;
        groom_name: string;
        bride_name: string;
        event_date: string;
        location: string;
        created_at: string;
      }>(
        `SELECT id, slug, title, template_id, theme_preset, status, plan_tier,
                groom_name, bride_name, event_date, location, created_at
         FROM invitations
         WHERE user_id = $1::uuid
         ORDER BY created_at DESC`,
        [userId],
      ),
    ]);

    if (userRes.rows.length === 0) {
      throw new NotFoundException('Akun partner tidak ditemukan.');
    }

    return {
      partnerCredits: Number(userRes.rows[0].partner_credits ?? 0),
      invitations: invRes.rows,
    };
  }

  async createWithCredit(userId: string, input: PartnerInvitationInput) {
    if (!this.db.isConfigured()) {
      throw new InternalServerErrorException(
        'DATABASE_URL belum dikonfigurasi.',
      );
    }

    const slug = normalizeSlug(
      typeof input?.slug === 'string' ? input.slug : '',
    );
    if (!slug || slug.length < 3) {
      throw new BadRequestException(
        'Slug minimal 3 karakter (huruf kecil, angka, tanda hubung).',
      );
    }

    const groomName =
      typeof input?.groom_name === 'string' ? input.groom_name.trim() : '';
    const brideName =
      typeof input?.bride_name === 'string' ? input.bride_name.trim() : '';
    if (!groomName || !brideName) {
      throw new BadRequestException(
        'Nama panggilan mempelai pria dan wanita wajib diisi.',
      );
    }

    const templateId =
      typeof input?.template_id === 'string' &&
      ALLOWED_TEMPLATES.includes(
        input.template_id.trim() as (typeof ALLOWED_TEMPLATES)[number],
      )
        ? input.template_id.trim()
        : 'royal-heirloom';

    const defaultPreset =
      templateId === 'sumi-vows'
        ? 'vermilion'
        : templateId === 'polaroid-doodle'
          ? 'sage'
          : 'gold';
    const themePreset =
      typeof input?.theme_preset === 'string' && input.theme_preset.trim()
        ? input.theme_preset.trim()
        : defaultPreset;

    const title =
      (typeof input?.title === 'string' ? input.title.trim() : '') ||
      `Pernikahan ${groomName} & ${brideName}`;
    const eventDate =
      typeof input?.event_date === 'string' ? input.event_date.trim() : '';
    const eventTime =
      typeof input?.event_time === 'string' ? input.event_time.trim() : '';
    const location =
      typeof input?.location === 'string' ? input.location.trim() : '';

    try {
      return await this.db.transaction(async (client) => {
        const creditRes = await client.query<{ partner_credits: number }>(
          `UPDATE users
           SET partner_credits = partner_credits - 1
           WHERE id = $1::uuid AND partner_credits >= 1
           RETURNING partner_credits`,
          [userId],
        );

        if (creditRes.rows.length === 0) {
          throw new BadRequestException(
            'Kredit partner tidak mencukupi. Hubungi Admin untuk top-up kredit.',
          );
        }

        const invRes = await client.query<{
          id: string;
          slug: string;
          title: string;
          template_id: string;
          theme_preset: string;
          status: string;
          plan_tier: string;
          groom_name: string;
          bride_name: string;
          event_date: string;
          location: string;
          created_at: string;
        }>(
          `INSERT INTO invitations (
             user_id, slug, title, template_id, theme_preset, status, plan_tier,
             expires_at, groom_name, bride_name, event_date, event_time, location
           )
           VALUES ($1::uuid, $2, $3, $4, $5, 'published', 'platinum', NULL, $6, $7, $8, $9, $10)
           RETURNING id, slug, title, template_id, theme_preset, status, plan_tier,
                     groom_name, bride_name, event_date, location, created_at`,
          [
            userId,
            slug,
            title,
            templateId,
            themePreset,
            groomName,
            brideName,
            eventDate,
            eventTime,
            location,
          ],
        );

        return {
          partnerCredits: Number(creditRes.rows[0].partner_credits ?? 0),
          invitation: invRes.rows[0],
        };
      });
    } catch (error: unknown) {
      const code = (error as { code?: string })?.code;
      if (code === '23505') {
        throw new ConflictException(
          `Slug "${slug}" sudah dipakai. Gunakan slug lain.`,
        );
      }
      throw error;
    }
  }
}
