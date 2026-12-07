import { Body, Controller, Get, Post, Req, UseGuards } from '@nestjs/common';
import { AuthGuard, type AuthenticatedRequest } from '../auth/auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { PartnerService, type PartnerInvitationInput } from './partner.service';

@Controller('partner')
@UseGuards(AuthGuard, RolesGuard)
@Roles('partner', 'admin')
export class PartnerController {
  constructor(private readonly partnerService: PartnerService) {}

  @Get('overview')
  async overview(@Req() req: AuthenticatedRequest) {
    return this.partnerService.getOverview(req.user!.id);
  }

  @Post('invitations')
  async createInvitation(
    @Req() req: AuthenticatedRequest,
    @Body() body: PartnerInvitationInput,
  ) {
    return this.partnerService.createWithCredit(req.user!.id, body ?? {});
  }
}
