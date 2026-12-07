import { Body, Controller, Get, Patch, Req, UseGuards } from '@nestjs/common';
import { AuthGuard, type AuthenticatedRequest } from '../auth/auth.guard';
import {
  InvitationsService,
  type UpdateInvitationInput,
} from './invitations.service';

@Controller('invitations')
@UseGuards(AuthGuard)
export class InvitationsController {
  constructor(private readonly invitationsService: InvitationsService) {}

  @Get()
  async findMine(@Req() req: AuthenticatedRequest) {
    const invitations = await this.invitationsService.findAllForUser(
      req.user!.id,
    );
    return {
      invitation: invitations[0] ?? null,
      invitations,
    };
  }

  @Patch()
  async updateMine(
    @Req() req: AuthenticatedRequest,
    @Body() body: UpdateInvitationInput,
  ) {
    const invitation = await this.invitationsService.updateForUser(
      req.user!.id,
      req.user!.role,
      body,
    );
    return { success: true, invitation };
  }
}
