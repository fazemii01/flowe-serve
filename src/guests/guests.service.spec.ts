import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { AuthService } from '../auth/auth.service';
import type { DatabaseService } from '../database/database.service';
import { GuestsService } from './guests.service';

describe('GuestsService', () => {
  let mockQuery: jest.Mock;
  let service: GuestsService;
  let mockAuth: {
    verifyQrTicketToken: jest.Mock;
    verifySessionToken: jest.Mock;
  };

  beforeEach(() => {
    mockQuery = jest.fn();
    const mockDb = {
      isConfigured: () => true,
      query: mockQuery,
    } as unknown as DatabaseService;
    mockAuth = {
      verifyQrTicketToken: jest.fn(),
      verifySessionToken: jest.fn(),
    };
    service = new GuestsService(mockDb, mockAuth as unknown as AuthService);
  });

  it('prevents Client A from listing Client B invitation guests', async () => {
    mockQuery.mockResolvedValueOnce({ rowCount: 0, rows: [] });

    await expect(
      service.listByInvitation('client-a', 'user', 'inv-of-client-b'),
    ).rejects.toThrow(NotFoundException);
  });

  it('validates max_pax bounds between 1 and 20', async () => {
    await expect(
      service.updateMaxPax('client-a', 'user', 'guest-1', 25),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.updateMaxPax('client-a', 'user', 'guest-1', 0),
    ).rejects.toThrow(BadRequestException);
  });

  it('flags duplicate QR check-in unless confirmDuplicate is true', async () => {
    const invitationId = '11111111-1111-4111-8111-111111111111';
    mockAuth.verifySessionToken.mockReturnValue({
      id: 'client-a',
      role: 'user',
      email: 'client-a@example.com',
      fullName: 'Client A',
    });
    mockAuth.verifyQrTicketToken.mockReturnValue({
      invitationId,
      guestCode: 'VIP01',
    });

    mockQuery
      .mockResolvedValueOnce({
        rows: [
          {
            id: invitationId,
            user_id: 'client-a',
            slug: 'andi-sari',
            title: 'Andi & Sari',
            groom_name: 'Andi',
            bride_name: 'Sari',
            event_date: '2026-12-20',
            location: 'Yogyakarta',
            content: {},
          },
        ],
      })
      .mockResolvedValueOnce({
        rows: [
          {
            id: 'guest-1',
            guest_name: 'Budi Santoso',
            whatsapp: null,
            category: 'VIP',
            guest_code: 'VIP01',
            invited_at: null,
            invited_channel: null,
            device_locked_at: null,
            device_label: null,
            device_lock_override: 'inherit',
            checked_in_at: '2026-12-20T09:00:00.000Z',
            checked_in_count: 2,
            table_label: 'VIP-1',
            first_opened_at: null,
            last_opened_at: null,
            open_count: 0,
            max_pax: 2,
          },
        ],
      })
      .mockResolvedValueOnce({
        rows: [
          {
            id: 'guest-1',
            guest_name: 'Budi Santoso',
            whatsapp: null,
            category: 'VIP',
            guest_code: 'VIP01',
            invited_at: null,
            invited_channel: null,
            device_locked_at: null,
            device_label: null,
            device_lock_override: 'inherit',
            checked_in_at: '2026-12-20T09:00:00.000Z',
            checked_in_count: 2,
            table_label: 'VIP-1',
            first_opened_at: null,
            last_opened_at: null,
            open_count: 0,
            max_pax: 2,
          },
        ],
      });

    const result = await service.processCheckinScan(
      {
        invitationId,
        payload: 'fgqr1.mock.sig',
      },
      { fg_session: 'valid-token' },
    );

    expect(result.status).toBe('already_checked_in');
  });
});
