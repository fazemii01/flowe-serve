import {
  Body,
  Controller,
  Get,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard, type AuthenticatedRequest } from '../auth/auth.guard';
import { RateLimitGuard } from '../common/rate-limit.guard';
import {
  RsvpService,
  type CreateRsvpInput,
  type RsvpManageResult,
  type RsvpSummaryResult,
} from './rsvp.service';

@Controller('rsvp')
export class RsvpController {
  constructor(private readonly rsvpService: RsvpService) {}

  @Post()
  @UseGuards(RateLimitGuard)
  async create(@Body() body: CreateRsvpInput) {
    return this.rsvpService.create(body);
  }

  @Get()
  async summary(
    @Query('invitationId') invitationId?: string,
  ): Promise<RsvpSummaryResult> {
    return this.rsvpService.summary(invitationId);
  }

  @Get('manage')
  @UseGuards(AuthGuard)
  async manage(
    @Req() req: AuthenticatedRequest,
    @Query('invitationId') invitationId = '',
  ): Promise<RsvpManageResult> {
    return this.rsvpService.manageSummary(
      req.user!.id,
      req.user!.role,
      invitationId,
    );
  }
}
