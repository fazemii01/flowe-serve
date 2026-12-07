# Flower Garden Backend (`serve`)

NestJS 11 + PostgreSQL REST API powering the Flower Garden wedding invitation platform.

## Tech Stack
- **Framework:** NestJS 11 (`@nestjs/platform-express`)
- **Database:** PostgreSQL (`pg` pool, idempotent startup migrations in `src/database/database.service.ts`, canonical DDL in `db/schema.sql`)
- **Auth:** HMAC-SHA256 signed `HttpOnly` session cookies (`fg_session`) + `scrypt` password hashing + signed reception QR tokens (`fgqr1.*`)
- **Billing:** Midtrans Snap integration + manual sandbox simulation (`src/billing/`)

## Modules
- `auth/` — Login, self-service registration (trial draft provisioning), `/api/auth/me`, role guards (`admin`, `partner`, `user`)
- `invitations/` — Client invitation CRUD, structured `InvitationContent` sanitization, Platinum White-Label gate
- `guests/` — Guest list management, WhatsApp invite tracking, Excel data, device-lock reset/override, `max_pax` seat quotas, WO QR check-in scanner (`checkin.controller.ts`), and 14-day engagement analytics (`/api/guests/analytics`)
- `public/` — Public slug resolution (`GET /api/public/invitations/:slug`), first-device lock claim (`POST /api/public/invitations/:slug/claim`), and bot-filtered open tracking (`POST /api/public/invitations/:slug/track`)
- `rsvp/` & `guestbook/` — Public RSVP and Guestbook endpoints protected by `RateLimitGuard` and honeypot anti-spam
- `media/` — PostgreSQL `BYTEA` image upload/serving (`media_assets`)
- `billing/` — Plans (`trial`, `silver`, `gold`, `platinum`), Midtrans Snap checkout, HMAC-verified webhooks
- `partner/` — WO & Reseller Agency endpoints using atomic `partner_credits` deduction
- `admin/` — Platform overview, user/partner management, invitation management, and billing order overrides

## Environment Variables
Create `.env` in `serve/`:
```env
PORT=3001
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/flower_garden
AUTH_SECRET=replace-with-strong-random-secret
CORS_ORIGIN=http://localhost:3000
MIDTRANS_SERVER_KEY=
MIDTRANS_IS_PRODUCTION=false
ALLOW_PAYMENT_SIMULATION=true
```

## Scripts
```powershell
npm install
npm run start:dev
npm run test
npm run check
```
