# Brelvano — Production Luxury E-Commerce Platform & Commercial Operations Suite

**Wear Better. Live Bolder.**

- **Design System**: Luxury Obsidian (`#0B0B0B`, `#141414`, `#1C1C1C`) & Metallic Gold (`#D4AF37`, `#C5A059`) with Dark/White storefront mode toggle.
- **Official Flagship**: Purbo Rampura, Dhaka, Bangladesh, 1219 · `brelvanofashion@gmail.com` · `+880 1812-102233`.

---

## 1. Modular Layered Backend Architecture

The backend is structured into cleanly separated, testable layers with zero circular dependencies and no business logic inside route definitions:

```text
server.ts                     # Production entrypoint (env check, DB connect, Vite/static mount, graceful shutdown)
server/
  app.ts                      # Express application factory (createApp) — directly testable in isolation
  config/                     # Validated Zod environment config facade (config/env.ts)
  models/                     # 19 core + operational Mongoose schemas, indexes, and TTL policies
  repositories/               # Direct per-document Mongoose CRUD, pagination, filtering, aggregation, atomic updates
  services/                   # Business logic: orderService (transactional), authService, catalogService,
                              #   adminOpsService, mongoLifecycle, systemHealth, migrationService
  controllers/                # HTTP request/response adapters (storefront, auth, order, admin)
  routes/                     # Canonical /api/v1/* router, backward-compatible /api/* adapter, SEO routes
  middleware/                 # Auth/RBAC guards, strict DB readiness gate, Helmet/CORS/sanitization/rate-limit, error handler
  validators/                 # Centralized Zod request schemas
  integrations/               # Firebase Admin SDK & Resend transactional email service
  jobs/                       # Bounded-retry background task runner
  utils/                      # Typed HTTP/503 errors, asyncHandler, formatters, safe sanitizers
  types/                      # Shared Express & repository TypeScript interfaces
  tests/                      # Automated repository, transaction, concurrency, RBAC, and API compatibility tests
scripts/
  migrate-to-mongo.ts         # Safe idempotent migration CLI (--dry-run default, --execute opt-in)
```

### Key Architectural Guarantees
- **Direct MongoDB Repositories (No Snapshot Sync)**: Every create, read, update, delete, filter, sort, pagination, and aggregation executes directly against Mongoose models (`server/repositories/`). Legacy full-database snapshot overwrites (`deleteMany({}) + insertMany(...)`) have been completely eliminated.
- **Strict Production Database Fail-Safe**: When `NODE_ENV=production` (or when `MONGODB_URI` is configured and unavailable), local JSON file persistence is strictly disabled and database-backed endpoints return clean HTTP `503 Service Unavailable` (`DB_UNAVAILABLE`) without leaking credentials or falling back to local files.
- **Transactional Order & Inventory Integrity**: `orderService` enforces idempotency keys, per-key concurrency locking, atomic conditional variant stock deduction (`stock >= quantity`), atomic coupon usage increments, inventory ledger recording, and payment/order persistence inside `mongoLifecycle.runTransaction` — using native MongoDB Replica Set sessions when connected to a replica set, or deterministic LIFO compensating rollbacks otherwise.
- **Canonical `/api/v1/*` + Backward-Compatible `/api/*`**: All endpoints are served canonically under `/api/v1/*` and mirrored transparently on `/api/*` (`X-API-Version: v1-compat`, `X-Canonical-Path`) so existing storefront, admin, and mobile clients work seamlessly without breaking changes.

---

## 2. MongoDB Atlas Schema Architecture (19 Core Collections)

Defined in `server/models/index.ts` with Mongoose validation, unique constraints, compound indexes, text search, soft-deletion fields, and TTL retention policies:

1. `users` — Unique `email`, `firebaseUid` sparse index, `status`, `group`, `deletedAt`
2. `products` — Unique `slug` & `sku`, compound `(categoryId, status, featured)`, full-text search index across `name`, `description`, `subcategory`, `brand`, `tags`
3. `categories` — Unique `slug`, ordered `displayOrder`
4. `subcategories` — Unique `(categoryId, slug)` (supports Women's 16 subcategories and Men's departments)
5. `orders` — Unique `orderNumber`, sparse unique `(idempotencyKey, customerEmail)` duplicate-order protection, compound `(userId, createdAt)` and `(status, createdAt)`
6. `payments` — Unique `paymentId`, sparse unique `idempotencyKey`, provider transaction references (never stores raw card PAN/CVV)
7. `coupons` — Unique uppercase `code`, active & expiry index
8. `reviews` — Compound `(productId, status, createdAt)`
9. `wishlists` — Unique `userId`
10. `addresses` — Indexed by `userId`
11. `notifications` — Indexed by `(recipient, createdAt)` + **90-day TTL retention**
12. `auditLogs` — Indexed by `(adminEmail, timestamp)` + **365-day TTL retention**
13. `carts` — Unique `sessionId` + **30-day TTL retention**
14. `inventoryTransactions` — Compound `(productId, variantId, createdAt)` ledger
15. `campaigns` — Active schedule index
16. `storeSettings` — Singleton store, shipping (`৳80` Inside Dhaka / `৳150` Outside Dhaka), payment, pixel & mobile config
17. `deviceTokens` — Unique `pushToken`, indexed by `(userId, platform)`
18. `sessions` — Unique `tokenHash` + **TTL expiry (`expiresAt`)**
19. `mobileApiKeys` — Unique `keyHash` (plaintext never stored)

Operational collections (`adminUsers`, `trafficEvents`, `analyticsEvents`, `newsletterSubscribers`, `loginHistory`, `systemMeta`) are also modeled directly in Mongoose.

---

## 3. Environment Setup (`.env`)

Copy `.env.example` to `.env` for local development, or use `.env.production.example` for production hosting (never commit `.env`):

```bash
cp .env.example .env
```

Startup configuration is validated with **Zod** (`config/env.ts` → `validateServerEnv()`). Malformed `MONGODB_URI`, short `ENCRYPTION_KEY`, or invalid `REDIS_URL` fail fast without logging secrets.

### MongoDB Atlas Setup
1. Create a replica-set cluster in **MongoDB Atlas** and configure Network Access (IP allowlist / VPC peering) and a least-privilege Database User.
2. Set `MONGODB_URI` and `MONGODB_DB_NAME=brelvano` in `.env` (or AI Studio **Settings → Secrets**).
3. Restart the server and open **Admin Dashboard → Overview** or **Settings & RBAC → Database & System Health**.
4. When MongoDB Atlas connects and passes a live server-side `admin().command({ ping: 1 })`, the Admin Panel displays **`DATABASE PERFECTLY CONNECTED`** with ping latency, replica-set transaction status, and collection count.

---

## 4. Safe Idempotent Data Migration & Rollback Plan

When migrating existing local development records (`data/brelvano-store.json`) to MongoDB Atlas:

1. **Dry-Run Inventory Check (zero writes)**:
   ```bash
   npm run migrate:check
   ```
   Inspects local JSON counts (categories, subcategories, products, variants, users, admin accounts, orders, coupons, reviews, etc.) and confirms readiness without touching MongoDB.
2. **Execute Idempotent Migration**:
   ```bash
   npm run migrate:run
   ```
   - Automatically creates a timestamped pre-migration backup (`data/brelvano-store.json.pre-migration-<timestamp>.bak.json`).
   - Uses `$setOnInsert` bulk upserts keyed by unique business IDs so existing MongoDB Atlas records are **never overwritten** and re-runs produce **zero duplicates**.
   - Verifies post-migration document counts in MongoDB Atlas against the source inventory.
3. **Rollback Plan**:
   - Keep the timestamped pre-migration backup JSON until post-migration traffic is verified.
   - To revert MongoDB Atlas to its pre-migration state, use **MongoDB Atlas Point-in-Time Recovery / Cloud Snapshot Restore**.

---

## 5. Key API Endpoints & Health Verification

- `GET /api/v1/health` (and legacy `GET /api/health`) — Public minimal health check (returns status, banner, API version, `requestId`; never leaks URIs, secrets, or internal IPs).
- `GET /api/v1/admin/system-health` — Admin-only live diagnostics (`requireAdmin('analytics:read')`) executing a real server-side MongoDB ping plus replica-set transaction support, Firebase Auth/Storage, Resend Email, Redis, and Mobile API status.
- `POST /api/v1/auth/firebase-session` — Exchanges a server-verified Firebase ID token for a Brelvano Bearer session.
- `GET /api/v1/openapi.json` & `GET /api/v1/mobile/openapi.json` — Live OpenAPI 3.0.3 specification covering storefront, checkout, tracking, receipts, and mobile app endpoints.
- `GET /api/v1/mobile/config` & `/api/v1/mobile/bootstrap` — Mobile client handshake, version enforcement, and absolute-URL catalog bootstrap.

---

## 6. Security Architecture (OWASP Aligned)

- **Headers & Transport**: Helmet (`X-Content-Type-Options`, `Referrer-Policy`, `X-DNS-Prefetch-Control`), `Permissions-Policy`, `Cache-Control: no-store` on auth/admin APIs, strict origin-allowlisted CORS, and 2 MB JSON payload limit.
- **Injection & Abuse Protection**: Zod input schemas, recursive `stripDollarKeys` NoSQL operator & prototype pollution stripping, configurable rate limiting (`RATE_LIMIT_WINDOW_MS`, `RATE_LIMIT_MAX_REQUESTS`), and per-account/IP brute-force lockout (`LoginAttemptGuard`, 5 attempts → 429 `Retry-After`).
- **Authoritative Server Business Logic**: Prices, discounts, coupons, Bangladesh delivery fees (`৳80` / `৳150`), atomic stock deduction, initial payment status (`Unpaid` for COD, `Pending Verification` for bKash/Nagad/Card), and order state-machine transitions are computed and enforced exclusively on the server.
- **RBAC**: 6 admin roles (`Super Admin`, `Admin`, `Product Manager`, `Order Manager`, `Marketing Manager`, `Customer Support`) enforced server-side via `requireAdmin(permission)`. Only `Super Admin` holds `team:write`.

---

## 7. Commands

```bash
npm run dev           # Start Express + Vite dev server on http://localhost:3000
npm run build         # Compile production client bundle into dist/
npm run start         # Start production Express server on port 3000
npm run lint          # Run TypeScript type check (tsc --noEmit)
npm run test          # Run full automated backend, repository, transaction, security & shared test suites
npm run migrate:check # Safe read-only dry-run migration inventory check
npm run migrate:run   # Execute idempotent $setOnInsert migration to MongoDB Atlas

# Validate Firestore security rules syntax
npx eslint firestore.rules

# Verify live public health endpoint
curl -s http://localhost:3000/api/v1/health
```
