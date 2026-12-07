import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  Res,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { AuthGuard, type AuthenticatedRequest } from './auth.guard';
import { AuthService, SESSION_COOKIE_NAME } from './auth.service';

interface LoginBody {
  email?: unknown;
  password?: unknown;
  remember_me?: unknown;
}

interface RegisterBody {
  email?: unknown;
  password?: unknown;
  full_name?: unknown;
  template_id?: unknown;
}

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('login')
  @HttpCode(HttpStatus.OK)
  async login(
    @Body() body: LoginBody,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const email = typeof body?.email === 'string' ? body.email : '';
    const password = typeof body?.password === 'string' ? body.password : '';
    const persistent = body?.remember_me !== false;
    const user = await this.authService.login(email, password);
    const token = this.authService.createSessionToken(user, persistent);

    res.cookie(
      SESSION_COOKIE_NAME,
      token,
      this.authService.getSessionCookieOptions(req, { persistent }),
    );

    return { user };
  }

  @Post('register')
  @HttpCode(HttpStatus.CREATED)
  async register(
    @Body() body: RegisterBody,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const email = typeof body?.email === 'string' ? body.email : '';
    const password = typeof body?.password === 'string' ? body.password : '';
    const fullName =
      typeof body?.full_name === 'string' ? body.full_name : undefined;
    const templateId =
      typeof body?.template_id === 'string' ? body.template_id : undefined;

    const user = await this.authService.register({
      email,
      password,
      fullName,
      templateId,
    });
    const token = this.authService.createSessionToken(user, true);

    res.cookie(
      SESSION_COOKIE_NAME,
      token,
      this.authService.getSessionCookieOptions(req, { persistent: true }),
    );

    return { user };
  }

  @Post('logout')
  @HttpCode(HttpStatus.OK)
  logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    res.clearCookie(
      SESSION_COOKIE_NAME,
      this.authService.getSessionCookieOptions(req, { clear: true }),
    );
    return { success: true };
  }

  @Get('me')
  @UseGuards(AuthGuard)
  async me(
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    const user = req.user?.id
      ? await this.authService.getUserById(req.user.id)
      : null;
    if (!user) {
      throw new UnauthorizedException('Unauthorized');
    }

    const persistent = req.sessionPersistent !== false;
    const renewedToken = this.authService.createSessionToken(user, persistent);
    res.cookie(
      SESSION_COOKIE_NAME,
      renewedToken,
      this.authService.getSessionCookieOptions(req, { persistent }),
    );

    return { user };
  }
}
