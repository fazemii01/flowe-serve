import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard, type AuthenticatedRequest } from '../auth/auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import {
  AdminService,
  type CreateInvitationInput,
  type CreateUserInput,
} from './admin.service';

@Controller('admin')
@UseGuards(AuthGuard, RolesGuard)
@Roles('admin')
export class AdminController {
  constructor(private readonly adminService: AdminService) {}

  @Get('overview')
  async overview() {
    return this.adminService.getOverview();
  }

  @Get('users')
  async listUsers() {
    const users = await this.adminService.listUsers();
    return { users };
  }

  @Post('users')
  async createUser(@Body() body: CreateUserInput) {
    const user = await this.adminService.createUser(body);
    return { user };
  }

  @Patch('users/:id/password')
  async resetPassword(
    @Param('id') id: string,
    @Body() body: { password?: unknown },
  ) {
    await this.adminService.resetUserPassword(id, body?.password);
    return { success: true };
  }

  @Patch('users/:id/partner')
  async updatePartner(
    @Param('id') id: string,
    @Body() body: { role?: unknown; creditDelta?: unknown },
  ) {
    const user = await this.adminService.updatePartnerSettings(id, body ?? {});
    return { user };
  }

  @Delete('users/:id')
  async deleteUser(@Param('id') id: string, @Req() req: AuthenticatedRequest) {
    await this.adminService.deleteUser(id, req.user!.id);
    return { success: true };
  }

  @Get('invitations')
  async listInvitations() {
    const invitations = await this.adminService.listInvitations();
    return { invitations };
  }

  @Post('invitations')
  async createInvitation(@Body() body: CreateInvitationInput) {
    const invitation = await this.adminService.createInvitation(body);
    return { invitation };
  }

  @Patch('invitations/:id')
  async updateInvitation(
    @Param('id') id: string,
    @Body() body: CreateInvitationInput,
  ) {
    await this.adminService.updateInvitation(id, body);
    return { success: true };
  }

  @Delete('invitations/:id')
  async deleteInvitation(@Param('id') id: string) {
    await this.adminService.deleteInvitation(id);
    return { success: true };
  }

  @Get('orders')
  async listOrders() {
    const orders = await this.adminService.listOrders();
    return { orders };
  }

  @Patch('orders/:id/mark-paid')
  async markOrderPaid(@Param('id') id: string) {
    const order = await this.adminService.markOrderPaid(id);
    return { order };
  }

  @Patch('invitations/:id/plan')
  async updateInvitationPlan(
    @Param('id') id: string,
    @Body()
    body: {
      plan_tier?: unknown;
      status?: unknown;
      extend_days?: unknown;
      lifetime?: unknown;
    },
  ) {
    const invitation = await this.adminService.updateInvitationPlan(
      id,
      body ?? {},
    );
    return { invitation };
  }
}
