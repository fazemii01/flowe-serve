import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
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

  @Delete(':id')
  async remove(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    await this.guestsService.deleteGuest(req.user!.id, req.user!.role, id);
    return { success: true };
  }
}
