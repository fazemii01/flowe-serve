import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';
import {
  AuthService,
  SESSION_COOKIE_NAME,
  type SessionUser,
} from './auth.service';

export interface AuthenticatedRequest extends Request {
  user?: SessionUser;
  sessionPersistent?: boolean;
}

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly authService: AuthService) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const cookies = req.cookies as Record<string, unknown> | undefined;
    const rawToken = cookies?.[SESSION_COOKIE_NAME];
    const token = typeof rawToken === 'string' ? rawToken : '';

    const verified = token
      ? this.authService.verifySessionTokenWithMeta(token)
      : null;
    if (!verified) {
      throw new UnauthorizedException('Unauthorized');
    }

    req.user = verified.user;
    req.sessionPersistent = verified.persistent;
    return true;
  }
}
