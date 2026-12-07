import { BadRequestException } from '@nestjs/common';
import type { DatabaseService } from '../database/database.service';
import { RsvpService } from './rsvp.service';

describe('RsvpService', () => {
  let mockQuery: jest.Mock;
  let service: RsvpService;

  beforeEach(() => {
    mockQuery = jest.fn();
    const mockDb = {
      isConfigured: () => true,
      query: mockQuery,
    } as unknown as DatabaseService;
    service = new RsvpService(mockDb);
  });

  it('silently discards submissions when the honeypot field is filled', async () => {
    const result = await service.create({
      invitation_id: 'inv-1',
      name: 'Spam Bot',
      attendance: 'hadir',
      guests: 2,
      website: 'https://spam-links.example',
    });

    expect(result).toEqual({ success: true });
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it('rejects RSVP guest count exceeding per-guest max_pax quota', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{ max_pax: 2 }] });

    await expect(
      service.create({
        invitation_id: 'inv-1',
        guestCode: 'VIP01',
        name: 'Budi',
        attendance: 'hadir',
        guests: 4,
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('persists RSVP when within max_pax quota', async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [{ max_pax: 3 }] })
      .mockResolvedValueOnce({ rows: [] });

    const result = await service.create({
      invitation_id: 'inv-1',
      guestCode: 'VIP01',
      name: 'Budi',
      attendance: 'hadir',
      guests: 2,
      message: 'Selamat menempuh hidup baru',
    });

    expect(result).toEqual({ success: true });
    expect(mockQuery).toHaveBeenCalledTimes(2);
  });
});
