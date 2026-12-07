import type { Request } from 'express';
import { AuthService } from '../auth/auth.service';
import type { DatabaseService } from '../database/database.service';
import { PublicService } from './public.service';

describe('PublicService', () => {
  let mockQuery: jest.Mock;
  let mockTransaction: jest.Mock;
  let service: PublicService;

  beforeEach(() => {
    process.env.AUTH_SECRET = 'test-public-secret';
    mockQuery = jest.fn();
    mockTransaction = jest.fn();
    const mockDb = {
      isConfigured: () => true,
      query: mockQuery,
      transaction: mockTransaction,
    } as unknown as DatabaseService;
    const authService = new AuthService(mockDb);
    service = new PublicService(mockDb, authService);
  });

  it('enforces invite_required when strict private mode is enabled without valid guest code', async () => {
    mockQuery.mockResolvedValueOnce({
      rows: [
        {
          id: 'inv-1',
          user_id: 'owner-1',
          slug: 'andi-sari',
          title: 'Andi & Sari',
          template_id: 'royal-heirloom',
          theme_preset: 'gold',
          status: 'published',
          groom_name: 'Andi',
          groom_full_name: 'Andi Pratama',
          bride_name: 'Sari',
          bride_full_name: 'Sari Wulandari',
          event_date: '2026-12-20',
          event_time: '09:00',
          location: 'Yogyakarta',
          maps_url: '',
          music_url: '',
          hashtag: '#AndiSari',
          footer_text: '',
          plan_tier: 'platinum',
          content: { security: { requireGuestCode: true } },
        },
      ],
    });

    const res = await service.getBySlug('andi-sari', '', {});
    expect(res.accessStatus).toBe('invite_required');
  });

  it('requires device claim when device lock is enabled and guest has not claimed yet', async () => {
    mockQuery
      .mockResolvedValueOnce({
        rows: [
          {
            id: 'inv-1',
            user_id: 'owner-1',
            slug: 'andi-sari',
            title: 'Andi & Sari',
            template_id: 'royal-heirloom',
            theme_preset: 'gold',
            status: 'published',
            groom_name: 'Andi',
            groom_full_name: 'Andi Pratama',
            bride_name: 'Sari',
            bride_full_name: 'Sari Wulandari',
            event_date: '2026-12-20',
            event_time: '09:00',
            location: 'Yogyakarta',
            maps_url: '',
            music_url: '',
            hashtag: '#AndiSari',
            footer_text: '',
            plan_tier: 'platinum',
            content: { security: { deviceLockEnabled: true } },
          },
        ],
      })
      .mockResolvedValueOnce({
        rows: [
          {
            id: 'guest-1',
            guest_name: 'Budi',
            category: 'VIP',
            guest_code: 'VIP01',
            device_token_hash: null,
            device_locked_at: null,
            device_label: null,
            device_lock_override: 'inherit',
            checked_in_at: null,
            checked_in_count: 0,
            table_label: null,
            max_pax: 2,
          },
        ],
      });

    const res = await service.getBySlug('andi-sari', 'VIP01', {});
    expect(res.accessStatus).toBe('needs_claim');
  });

  it('ignores social link-preview crawler User-Agents in trackOpen', async () => {
    const req = {
      headers: { 'user-agent': 'WhatsApp/2.23.20.0 A' },
      cookies: {},
    } as unknown as Request;

    const res = await service.trackOpen('andi-sari', 'VIP01', req);
    expect(res).toEqual({ ok: true, counted: false });
    expect(mockQuery).not.toHaveBeenCalled();
  });
});
