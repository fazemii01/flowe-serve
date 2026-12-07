import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { AuthGuard, type AuthenticatedRequest } from '../auth/auth.guard';
import { MediaService, type UploadMediaInput } from './media.service';

@Controller('media')
export class MediaController {
  constructor(private readonly mediaService: MediaService) {}

  @Post('upload')
  @UseGuards(AuthGuard)
  async upload(
    @Req() req: AuthenticatedRequest,
    @Body() body: UploadMediaInput,
  ) {
    const asset = await this.mediaService.uploadAsset(
      req.user!.id,
      req.user!.role,
      body,
    );
    return { asset };
  }

  @Get()
  @UseGuards(AuthGuard)
  async list(
    @Req() req: AuthenticatedRequest,
    @Query('invitationId') invitationId = '',
  ) {
    const assets = await this.mediaService.listForInvitation(
      invitationId,
      req.user!.id,
      req.user!.role,
    );
    return { assets };
  }

  @Get(':id')
  async serveFile(@Param('id') id: string, @Res() res: Response) {
    const asset = await this.mediaService.getBinaryAsset(id);
    res.setHeader('Content-Type', asset.mime_type);
    res.setHeader('Content-Length', String(asset.size_bytes));
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'");
    res.send(asset.data);
  }

  @Delete(':id')
  @UseGuards(AuthGuard)
  async remove(@Param('id') id: string, @Req() req: AuthenticatedRequest) {
    await this.mediaService.deleteAsset(id, req.user!.id, req.user!.role);
    return { success: true };
  }
}
