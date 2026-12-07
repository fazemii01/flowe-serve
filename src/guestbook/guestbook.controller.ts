import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard, type AuthenticatedRequest } from '../auth/auth.guard';
import { RateLimitGuard } from '../common/rate-limit.guard';
import {
  GuestbookService,
  type CreateGuestMessageInput,
} from './guestbook.service';

@Controller('guestbook')
export class GuestbookController {
  constructor(private readonly guestbookService: GuestbookService) {}

  @Get()
  async list(@Query('invitationId') invitationId = '') {
    const messages = await this.guestbookService.listVisible(invitationId);
    return { messages };
  }

  @Post()
  @UseGuards(RateLimitGuard)
  @HttpCode(HttpStatus.CREATED)
  async create(@Body() body: CreateGuestMessageInput) {
    const message = await this.guestbookService.create(body);
    return { message };
  }

  @Get('manage')
  @UseGuards(AuthGuard)
  async manage(
    @Req() req: AuthenticatedRequest,
    @Query('invitationId') invitationId = '',
  ) {
    const messages = await this.guestbookService.listForOwner(
      req.user!.id,
      req.user!.role,
      invitationId,
    );
    return { messages };
  }

  @Patch(':id')
  @UseGuards(AuthGuard)
  async toggleVisibility(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: { is_visible?: unknown },
  ) {
    await this.guestbookService.setVisibility(
      req.user!.id,
      req.user!.role,
      id,
      Boolean(body?.is_visible),
    );
    return { success: true };
  }

  @Delete(':id')
  @UseGuards(AuthGuard)
  async remove(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    await this.guestbookService.deleteMessage(req.user!.id, req.user!.role, id);
    return { success: true };
  }
}
