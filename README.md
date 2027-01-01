# My Finance

Personal finance management application — **Phase 2: Authentication & Security** (JavaScript / ES modules).

> Financial modules (transactions, income, expenses, budgets, savings, etc.) are intentionally not implemented yet.

## Monorepo Structure

```text
.
├── apps/
│   ├── api/                 # Express.js (ESM) + Argon2id + Zod + Prisma REST API
│   │   ├── prisma/
│   │   │   ├── migrations/  # Prisma SQL migrations
│   │   │   └── schema.prisma
│   │   └── tests/           # Automated Node test runner suite
│   └── web/                 # React + Vite (ESM) + React Router + Tailwind CSS + shadcn/ui + Recharts
├── packages/
│   └── shared/              # Shared JavaScript constants and Zod schemas
├── .env.example             # Root reference of required environment variables
├── .gitignore
├── .npmrc                   # Windows-friendly pnpm configuration (node-linker=hoisted)
├── package.json
├── pnpm-workspace.yaml
└── README.md
```

## Technology Stack

- **Frontend (`apps/web`):** React 19, Vite, JavaScript (ES modules), React Router, Tailwind CSS v4, shadcn/ui (`tsx: false`), Lucide React, Recharts
- **Backend (`apps/api`):** Node.js, Express 5, JavaScript (ES modules), Argon2id (`argon2`), HTTP-only cookie sessions, CSRF synchronizer protection, Helmet, `express-rate-limit`, Zod v4, REST API
- **Database:** PostgreSQL with Prisma ORM 6
- **Shared (`packages/shared`):** JavaScript (ES modules), Zod v4
- **Package Manager:** pnpm workspaces

## Security Model (Phase 2)

- **Password hashing:** Argon2id (`memoryCost: 65536`, `timeCost: 3`, `parallelism: 1`). Plaintext passwords are never persisted or logged. Unknown-email logins perform a dummy Argon2id verify to reduce timing enumeration.
- **Sessions:** Cryptographically random opaque tokens stored in HTTP-only, `SameSite=Lax` cookies (`mf_session`; `Secure` in production). Only SHA-256 hex digests (`token_hash`) are stored in PostgreSQL.
- **CSRF Protection:** Two-layer defense:
  1. Trusted `Origin` verification on state-changing requests (`POST`, `PUT`, `PATCH`, `DELETE`).
  2. Session-bound synchronizer token (`X-CSRF-Token` header) verified via `crypto.timingSafeEqual` against the SHA-256 hash stored on the session row. The frontend keeps the CSRF token strictly in React memory (never `localStorage`).
- **Rate Limiting:** `express-rate-limit` protects `/api/v1/auth/*` endpoints (`429 RATE_LIMIT_EXCEEDED`). Login limiter skips successful requests.
- **User Isolation:** `User` and `Session` models enforce normalized unique emails and indexed session ownership; future financial models must scope every record to `userId`.

## Monetary Value Convention

All financial values in future phases **must** be stored as integer **paise** using PostgreSQL `BIGINT` (`BigInt @db.BigInt` in Prisma). Never use floating-point arithmetic for financial calculations.

Shared helpers are provided in `@my-finance/shared` (`PAISE_PER_RUPEE`, `paiseStringSchema`, `paiseBigIntSchema`, `formatPaiseToInr`).

## Getting Started

### 1. Install Dependencies

```bash
pnpm install
```

### 2. Configure Environment Variables

```powershell
Copy-Item apps/api/.env.example apps/api/.env
Copy-Item apps/web/.env.example apps/web/.env.local
```

Update `apps/api/.env` with your PostgreSQL credentials in `DATABASE_URL`.

### 3. Prepare the Database (Prisma)

Create the PostgreSQL database (`my_finance`):

```sql
CREATE DATABASE my_finance;
```

Validate schema, generate client, and apply migrations:

```bash
pnpm prisma:validate
pnpm prisma:generate
pnpm prisma:migrate
```

### 4. Start Development Servers

```bash
pnpm dev       # API (:4000) + Web (:5173)
pnpm dev:api   # http://localhost:4000
pnpm dev:web   # http://localhost:5173
```

### 5. Run Tests, Lint & Build

```bash
pnpm --filter @my-finance/api test
pnpm lint
pnpm build
```

## API Endpoints

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/v1/health` | Public | Backend health check |
| `POST` | `/api/v1/auth/register` | Public (rate-limited) | Register user, create session, set cookie, return `{ user, csrfToken }` |
| `POST` | `/api/v1/auth/login` | Public (rate-limited) | Authenticate user, create new session, set cookie, return `{ user, csrfToken }` |
| `POST` | `/api/v1/auth/logout` | Session + CSRF | Revoke session in DB and clear cookie |
| `GET` | `/api/v1/auth/me` | Session | Return current authenticated user profile |
| `GET` | `/api/v1/auth/csrf` | Session | Rotate/issue session-bound CSRF token |
