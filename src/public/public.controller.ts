import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { AuthService } from '../auth/auth.service';
import { PublicService } from './public.service';

interface ClaimLockBody {
  guestCode?: unknown;
}

@Controller('public')
export class PublicController {
  constructor(
    private readonly publicService: PublicService,
    private readonly authService: AuthService,
  ) {}

  @Get('invitations/:slug')
  async getInvitation(
    @Param('slug') slug: string,
    @Query('to') to: string | undefined,
    @Req() req: Request,
  ) {
    const cookies = (req.cookies as Record<string, unknown> | undefined) ?? {};
    return this.publicService.getBySlug(slug, to, cookies);
  }

  @Post('invitations/:slug/claim')
  @HttpCode(HttpStatus.OK)
  async claimDeviceLock(
    @Param('slug') slug: string,
    @Body() body: ClaimLockBody,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const guestCode = typeof body?.guestCode === 'string' ? body.guestCode : '';
    const { cookie, response } = await this.publicService.claimDeviceLock(
      slug,
      guestCode,
      req,
    );

    if (cookie) {
      res.cookie(cookie.name, cookie.value, {
        ...this.authService.getSessionCookieOptions(req, { persistent: true }),
        maxAge: cookie.maxAge,
      });
    }

    return response;
  }

  @Post('invitations/:slug/track')
  @HttpCode(HttpStatus.OK)
  async trackInvitationOpen(
    @Param('slug') slug: string,
    @Body() body: ClaimLockBody,
    @Req() req: Request,
  ) {
    const guestCode = typeof body?.guestCode === 'string' ? body.guestCode : '';
    return this.publicService.trackOpen(slug, guestCode, req);
  }
}
