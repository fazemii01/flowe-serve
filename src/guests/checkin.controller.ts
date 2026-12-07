import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import { GuestsService } from './guests.service';

interface CheckinStatsBody {
  invitationId?: unknown;
  slug?: unknown;
  pin?: unknown;
}

interface CheckinScanBody {
  invitationId?: unknown;
  slug?: unknown;
  pin?: unknown;
  payload?: unknown;
  paxCount?: unknown;
  confirmDuplicate?: unknown;
}

@Controller('checkin')
export class CheckinController {
  constructor(private readonly guestsService: GuestsService) {}

  @Post('stats')
  @HttpCode(HttpStatus.OK)
  async getStats(@Body() body: CheckinStatsBody, @Req() req: Request) {
    const cookies = (req.cookies as Record<string, unknown> | undefined) ?? {};
    return this.guestsService.getCheckinStats(body ?? {}, cookies);
  }

  @Post('scan')
  @HttpCode(HttpStatus.OK)
  async scan(@Body() body: CheckinScanBody, @Req() req: Request) {
    const cookies = (req.cookies as Record<string, unknown> | undefined) ?? {};
    return this.guestsService.processCheckinScan(body ?? {}, cookies);
  }
}
