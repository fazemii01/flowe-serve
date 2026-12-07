import { Controller, Get, Param, Query } from '@nestjs/common';
import { PublicService } from './public.service';

@Controller('public')
export class PublicController {
  constructor(private readonly publicService: PublicService) {}

  @Get('invitations/:slug')
  async getInvitation(@Param('slug') slug: string, @Query('to') to?: string) {
    return this.publicService.getBySlug(slug, to);
  }
}
