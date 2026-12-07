import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
} from '@nestjs/common';
import type { Request } from 'express';

const WINDOW_MS = 10 * 60 * 1000;
const MAX_REQUESTS_PER_WINDOW = 8;
const MAX_TRACKED_KEYS = 2000;

@Injectable()
export class RateLimitGuard implements CanActivate {
  private readonly hits = new Map<string, number[]>();

  private resolveClientIp(req: Request): string {
    const forwarded = req.headers['x-forwarded-for'];
    if (typeof forwarded === 'string' && forwarded.trim()) {
      return forwarded.split(',')[0].trim();
    }
    return req.ip || req.socket?.remoteAddress || 'unknown';
  }

  private pruneStaleEntries(cutoff: number): void {
    if (this.hits.size <= MAX_TRACKED_KEYS) return;
    for (const [key, timestamps] of this.hits.entries()) {
      const fresh = timestamps.filter((ts) => ts > cutoff);
      if (fresh.length === 0) {
        this.hits.delete(key);
      } else {
        this.hits.set(key, fresh);
      }
    }
  }

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Request>();
    const ip = this.resolveClientIp(req);
    const routeKey = `${req.method}:${req.baseUrl || req.path}:${ip}`;
    const now = Date.now();
    const cutoff = now - WINDOW_MS;

    this.pruneStaleEntries(cutoff);

    const recent = (this.hits.get(routeKey) ?? []).filter((ts) => ts > cutoff);
    if (recent.length >= MAX_REQUESTS_PER_WINDOW) {
      throw new HttpException(
        'Terlalu banyak permintaan dari perangkat ini. Silakan coba lagi beberapa menit lagi.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    recent.push(now);
    this.hits.set(routeKey, recent);
    return true;
  }
}
