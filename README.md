# Last Pair

An independent sneaker store built on **Cloudflare Workers**, **D1 (SQLite)**, and vanilla JavaScript — with atomic stock reservation, idempotent checkout, order tracking, and a passcode-protected owner dashboard.

## Features

- **Storefront (`/`)**: Filter by brand, UK size, and price; live stock counts per size; persistent shopping bag.
- **Idempotent Checkout (`/api/checkout`)**: Server-side price lookup and SQLite triggers (`drizzle/0000_shop.sql`) prevent overselling on the last pair.
- **Order Tracking (`/track`)**: Private UUIDv4 order reference lookup showing status and line items.
- **Owner Dashboard (`/owner`)**: Manage orders (`Placed → Packed → Shipped → Delivered` / `Cancelled` with automatic stock restore) and edit products/inventory. Protected by an `OWNER_PASSCODE` (`HttpOnly`, `SameSite=Strict`, HMAC-signed session cookie) or Cloudflare Access JWT.

## Local Development

Requires **Node.js 24+**.

```bash
npm start
```

- Shop: `http://127.0.0.1:3000`
- Owner dashboard: `http://127.0.0.1:3000/owner` (auto-authenticated on loopback)
- Local data persists in `last-pair.sqlite` (gitignored).

## Tests

```bash
npm test
```

Builds the Worker bundle (`dist/server/index.js`) and runs in-memory SQLite checks for catalog seeding, concurrent last-pair checkout, idempotent retries, server-side pricing, order tracking, owner auth (Access JWT & passcode cookie), origin checks, and security headers.

## Deploying to Cloudflare Workers + D1

1. **Create a D1 database** and apply the schema:
   ```bash
   npx wrangler d1 create last-pair-db
   npx wrangler d1 execute last-pair-db --remote --file=drizzle/0000_shop.sql
   ```
2. **Update `wrangler.toml`** with your `database_id`.
3. **Set the owner passcode secret:**
   ```bash
   npx wrangler secret put OWNER_PASSCODE
   ```
   *(Optional: to use Cloudflare Access instead, configure `ACCESS_TEAM_DOMAIN`, `ACCESS_AUD`, and `OWNER_EMAIL` — see `.env.example`.)*
4. **Deploy:**
   ```bash
   npx wrangler deploy
   ```
