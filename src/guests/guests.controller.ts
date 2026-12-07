import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard, type AuthenticatedRequest } from '../auth/auth.guard';
import { GuestsService, type IncomingGuestInput } from './guests.service';

interface CreateGuestsBody {
  invitationId?: unknown;
  guests?: unknown;
  guest_name?: unknown;
  whatsapp?: unknown;
  category?: unknown;
}

interface UpdateInviteStatusBody {
  invited?: unknown;
  channel?: unknown;
}

interface UpdateLockOverrideBody {
  override?: unknown;
}

interface UpdateTableBody {
  tableLabel?: unknown;
}

interface UpdateCheckinBody {
  checkedIn?: unknown;
  paxCount?: unknown;
}

interface UpdateMaxPaxBody {
  maxPax?: unknown;
}

@Controller('guests')
@UseGuards(AuthGuard)
export class GuestsController {
  constructor(private readonly guestsService: GuestsService) {}

  @Get()
  async list(
    @Req() req: AuthenticatedRequest,
    @Query('invitationId') invitationId = '',
  ) {
    const guests = await this.guestsService.listByInvitation(
      req.user!.id,
      req.user!.role,
      invitationId,
    );
    return { guests };
  }

  @Get('analytics')
  async analytics(
    @Req() req: AuthenticatedRequest,
    @Query('invitationId') invitationId = '',
  ) {
    return this.guestsService.getAnalytics(
      req.user!.id,
      req.user!.role,
      invitationId,
    );
  }

  @Post()
  async create(
    @Req() req: AuthenticatedRequest,
    @Body() body: CreateGuestsBody,
  ) {
    const invitationId =
      typeof body?.invitationId === 'string' ? body.invitationId : '';
    const guests: IncomingGuestInput[] = Array.isArray(body?.guests)
      ? (body.guests as IncomingGuestInput[])
      : typeof body?.guest_name === 'string'
        ? [
            {
              guest_name: body.guest_name,
              whatsapp: body.whatsapp,
              category: body.category,
            },
          ]
        : [];
    const inserted = await this.guestsService.bulkInsert(
      req.user!.id,
      req.user!.role,
      invitationId,
      guests,
    );
    return { inserted };
  }

  @Patch(':id/invite-status')
  async updateInviteStatus(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: UpdateInviteStatusBody,
  ) {
    if (typeof body?.invited !== 'boolean') {
      throw new BadRequestException('Status invited wajib berupa boolean.');
    }
    const guest = await this.guestsService.updateInviteStatus(
      req.user!.id,
      req.user!.role,
      id,
      body.invited,
      body.channel,
    );
    return { guest };
  }

  @Patch(':id/reset-lock')
  async resetLock(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    const guest = await this.guestsService.resetDeviceLock(
      req.user!.id,
      req.user!.role,
      id,
    );
    return { guest };
  }

  @Patch(':id/lock-override')
  async updateLockOverride(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: UpdateLockOverrideBody,
  ) {
    const guest = await this.guestsService.updateDeviceLockOverride(
      req.user!.id,
      req.user!.role,
      id,
      body?.override,
    );
    return { guest };
  }

  @Patch(':id/table')
  async updateTable(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: UpdateTableBody,
  ) {
    const guest = await this.guestsService.updateTableLabel(
      req.user!.id,
      req.user!.role,
      id,
      body?.tableLabel,
    );
    return { guest };
  }

  @Patch(':id/checkin')
  async updateCheckin(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: UpdateCheckinBody,
  ) {
    if (typeof body?.checkedIn !== 'boolean') {
      throw new BadRequestException('Status checkedIn wajib berupa boolean.');
    }
    const guest = await this.guestsService.updateCheckinManual(
      req.user!.id,
      req.user!.role,
      id,
      body.checkedIn,
      body.paxCount,
    );
    return { guest };
  }

  @Patch(':id/max-pax')
  async updateMaxPax(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: UpdateMaxPaxBody,
  ) {
    const guest = await this.guestsService.updateMaxPax(
      req.user!.id,
      req.user!.role,
      id,
      body?.maxPax,
    );
    return { guest };
  }

  @Delete(':id')
  async remove(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    await this.guestsService.deleteGuest(req.user!.id, req.user!.role, id);
    return { success: true };
  }
}
