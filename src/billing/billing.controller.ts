import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard, type AuthenticatedRequest } from '../auth/auth.guard';
import { BillingService } from './billing.service';

interface CreateCheckoutBody {
  invitationId?: unknown;
  planId?: unknown;
}

@Controller('billing')
export class BillingController {
  constructor(private readonly billingService: BillingService) {}

  @Get('plans')
  async plans() {
    return this.billingService.listPlans();
  }

  @Get('orders')
  @UseGuards(AuthGuard)
  async listOrders(
    @Req() req: AuthenticatedRequest,
    @Query('invitationId') invitationId?: string,
  ) {
    const orders = await this.billingService.listOrders(
      req.user!.id,
      req.user!.role,
      invitationId,
    );
    return { orders };
  }

  @Post('checkout')
  @UseGuards(AuthGuard)
  async checkout(
    @Req() req: AuthenticatedRequest,
    @Body() body: CreateCheckoutBody,
  ) {
    return this.billingService.createCheckout(
      req.user!.id,
      req.user!.role,
      body?.invitationId,
      body?.planId,
      req.user!.email,
      req.user!.fullName,
    );
  }

  @Post('orders/:orderCode/simulate-paid')
  @UseGuards(AuthGuard)
  @HttpCode(HttpStatus.OK)
  async simulatePaid(
    @Req() req: AuthenticatedRequest,
    @Param('orderCode') orderCode: string,
  ) {
    const order = await this.billingService.simulateOrderPaid(
      req.user!.id,
      req.user!.role,
      orderCode,
    );
    return { order };
  }

  @Post('webhook')
  @HttpCode(HttpStatus.OK)
  async midtransWebhook(@Body() body: Record<string, unknown>) {
    return this.billingService.handleMidtransWebhook(body ?? {});
  }
}
