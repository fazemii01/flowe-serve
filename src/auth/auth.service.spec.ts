import type { DatabaseService } from '../database/database.service';
import { AuthService } from './auth.service';

describe('AuthService', () => {
  let service: AuthService;

  beforeEach(() => {
    process.env.AUTH_SECRET = 'test-auth-secret-unit';
    const mockDb = {
      isConfigured: () => true,
      query: jest.fn(),
    } as unknown as DatabaseService;
    service = new AuthService(mockDb);
  });

  it('signs and verifies session tokens for partner and admin roles', () => {
    const token = service.createSessionToken(
      {
        id: 'user-1',
        email: 'wo@flowergarden.id',
        role: 'partner',
        fullName: 'WO Studio',
      },
      true,
    );

    const verified = service.verifySessionTokenWithMeta(token);
    expect(verified).not.toBeNull();
    expect(verified?.persistent).toBe(true);
    expect(verified?.user.role).toBe('partner');
    expect(verified?.user.email).toBe('wo@flowergarden.id');
  });

  it('rejects tampered session tokens', () => {
    const token = service.createSessionToken(
      {
        id: 'user-1',
        email: 'client@example.com',
        role: 'user',
        fullName: 'Client',
      },
      false,
    );
    const tampered = `${token.slice(0, -4)}xxxx`;
    expect(service.verifySessionToken(tampered)).toBeNull();
  });

  it('signs and verifies QR ticket tokens and rejects tampering', () => {
    const ticket = service.createQrTicketToken('inv-123', 'GUEST01');
    expect(ticket.startsWith('fgqr1.')).toBe(true);

    const parsed = service.verifyQrTicketToken(ticket);
    expect(parsed).toEqual({
      invitationId: 'inv-123',
      guestCode: 'GUEST01',
    });

    const tampered = `${ticket.slice(0, -3)}abc`;
    expect(service.verifyQrTicketToken(tampered)).toBeNull();
  });
});
