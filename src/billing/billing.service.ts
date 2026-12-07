import crypto from 'crypto';
import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import type { UserRole } from '../auth/auth.service';
import { DatabaseService } from '../database/database.service';

export type PlanTier = 'trial' | 'silver' | 'gold' | 'platinum';
export type GatewayMode =
  'midtrans_live' | 'midtrans_sandbox' | 'manual_sandbox';

export interface PlanRow {
  id: PlanTier;
  name: string;
  price_idr: number;
  duration_days: number | null;
  max_guests: number | null;
  features: string[];
  is_active: boolean;
}

export interface OrderRow {
  id: string;
  order_code: string;
  user_id: string;
  invitation_id: string;
  invitation_slug?: string;
  owner_email?: string;
  plan_id: PlanTier;
  plan_name?: string;
  amount_idr: number;
  status: 'pending' | 'paid' | 'expired' | 'failed' | 'cancelled';
  gateway: string;
  snap_token: string | null;
  payment_url: string | null;
  paid_at: string | null;
  created_at: string;
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Injectable()
export class BillingService {
  constructor(private readonly db: DatabaseService) {}

  private ensureDb(): void {
    if (!this.db.isConfigured()) {
      throw new InternalServerErrorException(
        'DATABASE_URL belum dikonfigurasi.',
      );
    }
  }

  private getMidtransServerKey(): string {
    return process.env.MIDTRANS_SERVER_KEY?.trim() ?? '';
  }

  private isMidtransProduction(): boolean {
    return process.env.MIDTRANS_IS_PRODUCTION?.trim().toLowerCase() === 'true';
  }

  getGatewayMode(): GatewayMode {
    if (!this.getMidtransServerKey()) return 'manual_sandbox';
    return this.isMidtransProduction() ? 'midtrans_live' : 'midtrans_sandbox';
  }

  async listPlans(): Promise<{
    plans: PlanRow[];
    gatewayMode: GatewayMode;
    canSimulatePayments: boolean;
  }> {
    this.ensureDb();
    const { rows } = await this.db.query<PlanRow>(
      `SELECT id, name, price_idr, duration_days, max_guests, features, is_active
       FROM plans
       WHERE is_active = true
       ORDER BY price_idr ASC`,
    );

    const gatewayMode = this.getGatewayMode();
    return {
      plans: rows,
      gatewayMode,
      canSimulatePayments:
        process.env.NODE_ENV !== 'production' &&
        gatewayMode === 'manual_sandbox',
    };
  }

  async listOrders(
    userId: string,
    role: UserRole,
    invitationIdRaw?: string,
  ): Promise<OrderRow[]> {
    this.ensureDb();
    const invitationId = invitationIdRaw?.trim() ?? '';
    if (invitationId && !UUID_PATTERN.test(invitationId)) {
      throw new BadRequestException('invitationId tidak valid.');
    }

    const conditions: string[] = [];
    const params: unknown[] = [];

    if (role !== 'admin') {
      params.push(userId);
      conditions.push(`o.user_id = $${params.length}::uuid`);
    }
    if (invitationId) {
      params.push(invitationId);
      conditions.push(`o.invitation_id = $${params.length}::uuid`);
    }

    const whereSql =
      conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const { rows } = await this.db.query<OrderRow>(
      `SELECT o.id, o.order_code, o.user_id, o.invitation_id,
              i.slug AS invitation_slug,
              u.email AS owner_email,
              o.plan_id,
              p.name AS plan_name,
              o.amount_idr, o.status, o.gateway, o.snap_token, o.payment_url,
              o.paid_at, o.created_at
       FROM orders o
       JOIN invitations i ON i.id = o.invitation_id
       JOIN users u ON u.id = o.user_id
       JOIN plans p ON p.id = o.plan_id
       ${whereSql}
       ORDER BY o.created_at DESC
       LIMIT 100`,
      params,
    );

    return rows;
  }

  async createCheckout(
    userId: string,
    role: UserRole,
    invitationIdRaw: unknown,
    planIdRaw: unknown,
    customerEmail?: string,
    customerName?: string | null,
  ): Promise<{
    order: OrderRow;
    gatewayMode: GatewayMode;
    canSimulatePayments: boolean;
  }> {
    this.ensureDb();
    const invitationId =
      typeof invitationIdRaw === 'string' ? invitationIdRaw.trim() : '';
    const planId = typeof planIdRaw === 'string' ? planIdRaw.trim() : '';

    if (!UUID_PATTERN.test(invitationId)) {
      throw new BadRequestException('ID undangan tidak valid.');
    }
    if (!planId || planId === 'trial') {
      throw new BadRequestException(
        'Pilih paket berbayar (silver, gold, atau platinum).',
      );
    }

    const invRes = await this.db.query<{
      id: string;
      user_id: string;
      slug: string;
      title: string;
    }>(
      role === 'admin'
        ? 'SELECT id, user_id, slug, title FROM invitations WHERE id = $1::uuid LIMIT 1'
        : 'SELECT id, user_id, slug, title FROM invitations WHERE id = $1::uuid AND user_id = $2::uuid LIMIT 1',
      role === 'admin' ? [invitationId] : [invitationId, userId],
    );

    const invitation = invRes.rows[0];
    if (!invitation) {
      throw new NotFoundException('Undangan tidak ditemukan.');
    }

    const planRes = await this.db.query<PlanRow>(
      'SELECT id, name, price_idr, duration_days, max_guests, features, is_active FROM plans WHERE id = $1 AND is_active = true LIMIT 1',
      [planId],
    );
    const plan = planRes.rows[0];
    if (!plan || plan.price_idr <= 0) {
      throw new BadRequestException('Paket tidak tersedia untuk checkout.');
    }

    const dateTag = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const orderCode = `FG-${dateTag}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const gatewayMode = this.getGatewayMode();

    const insertRes = await this.db.query<OrderRow>(
      `INSERT INTO orders (
         order_code, user_id, invitation_id, plan_id, amount_idr, status, gateway
       )
       VALUES ($1, $2::uuid, $3::uuid, $4, $5, 'pending', $6)
       RETURNING id, order_code, user_id, invitation_id, plan_id, amount_idr,
                 status, gateway, snap_token, payment_url, paid_at, created_at`,
      [
        orderCode,
        invitation.user_id,
        invitation.id,
        plan.id,
        plan.price_idr,
        gatewayMode === 'manual_sandbox' ? 'manual_sandbox' : 'midtrans',
      ],
    );

    let order = insertRes.rows[0];

    const serverKey = this.getMidtransServerKey();
    if (serverKey) {
      const snapEndpoint = this.isMidtransProduction()
        ? 'https://app.midtrans.com/snap/v1/transactions'
        : 'https://app.sandbox.midtrans.com/snap/v1/transactions';

      const authHeader = Buffer.from(`${serverKey}:`, 'utf8').toString(
        'base64',
      );
      const snapRes = await fetch(snapEndpoint, {
        method: 'POST',
        headers: {
          Authorization: `Basic ${authHeader}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          transaction_details: {
            order_id: order.order_code,
            gross_amount: plan.price_idr,
          },
          item_details: [
            {
              id: plan.id,
              price: plan.price_idr,
              quantity: 1,
              name: `Flower Garden ${plan.name} (/${invitation.slug})`.slice(
                0,
                50,
              ),
            },
          ],
          customer_details: {
            first_name: customerName || invitation.slug,
            email: customerEmail,
          },
        }),
      });

      const snapPayload = (await snapRes.json().catch(() => null)) as {
        token?: string;
        redirect_url?: string;
        error_messages?: string[];
      } | null;

      if (!snapRes.ok || !snapPayload?.redirect_url) {
        await this.db.query(
          "UPDATE orders SET status = 'failed', gateway_payload = $2::jsonb WHERE id = $1::uuid",
          [
            order.id,
            JSON.stringify(snapPayload ?? { error: snapRes.statusText }),
          ],
        );
        throw new BadRequestException(
          snapPayload?.error_messages?.[0] ||
            'Gagal membuat transaksi pembayaran Midtrans.',
        );
      }

      const updRes = await this.db.query<OrderRow>(
        `UPDATE orders
         SET snap_token = $1, payment_url = $2, gateway_payload = $3::jsonb
         WHERE id = $4::uuid
         RETURNING id, order_code, user_id, invitation_id, plan_id, amount_idr,
                   status, gateway, snap_token, payment_url, paid_at, created_at`,
        [
          snapPayload.token ?? null,
          snapPayload.redirect_url,
          JSON.stringify(snapPayload),
          order.id,
        ],
      );
      order = updRes.rows[0] ?? order;
    }

    return {
      order: {
        ...order,
        invitation_slug: invitation.slug,
        plan_name: plan.name,
      },
      gatewayMode,
      canSimulatePayments:
        process.env.NODE_ENV !== 'production' &&
        gatewayMode === 'manual_sandbox',
    };
  }

  private async settleOrderInTx(
    client: PoolClient,
    whereColumn: 'id' | 'order_code',
    lookupValue: string,
    gatewayPayload?: unknown,
  ): Promise<OrderRow> {
    const orderRes = await client.query<
      OrderRow & { duration_days: number | null }
    >(
      `SELECT o.id, o.order_code, o.user_id, o.invitation_id, o.plan_id,
              o.amount_idr, o.status, o.gateway, o.snap_token, o.payment_url,
              o.paid_at, o.created_at, p.duration_days, p.name AS plan_name
       FROM orders o
       JOIN plans p ON p.id = o.plan_id
       WHERE o.${whereColumn} = $1
       FOR UPDATE`,
      [lookupValue],
    );

    const existing = orderRes.rows[0];
    if (!existing) {
      throw new NotFoundException('Pesanan tidak ditemukan.');
    }

    if (existing.status === 'paid') {
      return existing;
    }

    const updatedOrderRes = await client.query<OrderRow>(
      `UPDATE orders
       SET status = 'paid',
           paid_at = now(),
           gateway_payload = CASE WHEN $2::jsonb IS NULL THEN gateway_payload ELSE $2::jsonb END
       WHERE id = $1::uuid
       RETURNING id, order_code, user_id, invitation_id, plan_id, amount_idr,
                 status, gateway, snap_token, payment_url, paid_at, created_at`,
      [existing.id, gatewayPayload ? JSON.stringify(gatewayPayload) : null],
    );

    await client.query(
      `UPDATE invitations
       SET plan_tier = $1::text,
           status = 'published',
           expires_at = CASE
             WHEN $2::integer IS NULL THEN NULL
             ELSE GREATEST(COALESCE(expires_at, now()), now()) + ($2::integer * interval '1 day')
           END,
           updated_at = now()
       WHERE id = $3::uuid`,
      [existing.plan_id, existing.duration_days, existing.invitation_id],
    );

    return {
      ...updatedOrderRes.rows[0],
      plan_name: existing.plan_name,
    };
  }

  async settleOrderById(
    orderId: string,
    sourceNote = 'admin_manual',
  ): Promise<OrderRow> {
    this.ensureDb();
    const trimmed = orderId.trim();
    if (!UUID_PATTERN.test(trimmed)) {
      throw new BadRequestException('ID pesanan tidak valid.');
    }
    return this.db.transaction((client) =>
      this.settleOrderInTx(client, 'id', trimmed, { approvedBy: sourceNote }),
    );
  }

  async simulateOrderPaid(
    userId: string,
    role: UserRole,
    orderCodeRaw: string,
  ): Promise<OrderRow> {
    this.ensureDb();
    if (process.env.NODE_ENV === 'production' || this.getMidtransServerKey()) {
      throw new BadRequestException(
        'Simulasi pembayaran hanya tersedia di mode sandbox lokal tanpa server key.',
      );
    }

    const orderCode = orderCodeRaw.trim();
    if (!orderCode) {
      throw new BadRequestException('Kode pesanan wajib diisi.');
    }

    const checkRes = await this.db.query<{ user_id: string }>(
      'SELECT user_id FROM orders WHERE order_code = $1 LIMIT 1',
      [orderCode],
    );
    const target = checkRes.rows[0];
    if (!target || (role !== 'admin' && target.user_id !== userId)) {
      throw new NotFoundException('Pesanan tidak ditemukan.');
    }

    return this.db.transaction((client) =>
      this.settleOrderInTx(client, 'order_code', orderCode, {
        simulatedSandbox: true,
      }),
    );
  }

  async handleMidtransWebhook(
    body: Record<string, unknown>,
  ): Promise<{ ok: true }> {
    this.ensureDb();
    const serverKey = this.getMidtransServerKey();
    if (!serverKey) {
      throw new UnauthorizedException('Midtrans webhook belum dikonfigurasi.');
    }

    const orderId =
      typeof body?.order_id === 'string' ? body.order_id.trim() : '';
    const statusCode =
      typeof body?.status_code === 'string'
        ? body.status_code.trim()
        : typeof body?.status_code === 'number'
          ? String(body.status_code)
          : '';
    const grossAmount =
      typeof body?.gross_amount === 'string'
        ? body.gross_amount.trim()
        : typeof body?.gross_amount === 'number'
          ? String(body.gross_amount)
          : '';
    const signatureKey =
      typeof body?.signature_key === 'string'
        ? body.signature_key.trim().toLowerCase()
        : '';

    if (!orderId || !statusCode || !grossAmount || !signatureKey) {
      throw new BadRequestException('Payload webhook Midtrans tidak lengkap.');
    }

    const expectedSig = crypto
      .createHash('sha512')
      .update(`${orderId}${statusCode}${grossAmount}${serverKey}`)
      .digest('hex')
      .toLowerCase();

    const a = Buffer.from(signatureKey, 'utf8');
    const b = Buffer.from(expectedSig, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      throw new UnauthorizedException('Signature webhook tidak valid.');
    }

    const txStatus =
      typeof body?.transaction_status === 'string'
        ? body.transaction_status
        : '';
    const fraudStatus =
      typeof body?.fraud_status === 'string' ? body.fraud_status : '';

    if (
      txStatus === 'settlement' ||
      (txStatus === 'capture' && fraudStatus !== 'challenge')
    ) {
      await this.db.transaction((client) =>
        this.settleOrderInTx(client, 'order_code', orderId, body),
      );
    } else if (
      txStatus === 'expire' ||
      txStatus === 'cancel' ||
      txStatus === 'deny'
    ) {
      const nextStatus =
        txStatus === 'expire'
          ? 'expired'
          : txStatus === 'cancel'
            ? 'cancelled'
            : 'failed';
      await this.db.query(
        `UPDATE orders
         SET status = $1::text, gateway_payload = $2::jsonb
         WHERE order_code = $3 AND status = 'pending'`,
        [nextStatus, JSON.stringify(body), orderId],
      );
    }

    return { ok: true };
  }
}
