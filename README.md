# OpsFlow

OpsFlow is a multi-tenant workspace for enterprise procure-to-pay operations. The workspace includes accounts, organization administration, supplier and catalogue management, department budgets, purchase requisitions, configurable approval workflows, purchase orders, warehouse receiving, inventory, supplier invoicing, and simulated settlements.

## Run locally

Use Docker Desktop in Linux-container mode, Docker Compose, and Node.js 22 LTS for host checks. On Windows PowerShell, use `npm.cmd` if script execution disables `npm.ps1`.

1. Copy `.env.example` to `.env` and set `POSTGRES_PASSWORD` to a random hexadecimal string. The local Compose database URL expects a URL-safe value.
2. Run `docker compose up -d --build --wait`.
3. Open the [OpsFlow public site](http://localhost:3000), the [authenticated workspace](http://localhost:3000/app), [Mailpit](http://localhost:8025), or [Swagger](http://localhost:3000/api/docs).
4. For synthetic fixtures, set `DEMO_PASSWORD` in your shell to a local-only password of at least 12 characters and run `docker compose exec -T -e DEMO_PASSWORD api npm run seed`. The seeded sign-ins are `owner@demo.opsflow.test`, `admin@demo.opsflow.test` and `employee@demo.opsflow.test`. The seed preserves existing records and passwords. The owner belongs to Northline Supply and Fieldwork Studio. The administrator and employee belong only to Northline Supply.

Use `docker compose ps` and `/api/health` to inspect readiness. Named volumes hold database, queue, and local mail data. The restart test checks the current session and stored records after restarting the app and its data services.

## GitHub Codespaces

Open this repository in a Codespace and select the checked-in `.devcontainer/devcontainer.json` configuration. Initialization creates an ignored `.env` with random database, demo and simulator-signing credentials; the database, Redis and mail services are private. The application is served on port 3000 and uses the Codespaces HTTPS origin with secure cookies. The first Codespaces post-create step seeds synthetic demo users with a generated password from the ignored `.env`; local runs seed only when explicitly requested with `npm run seed`. To enable optional Google sign-in or an external SMTP service, add `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER` and `SMTP_PASSWORD` as Codespaces secrets before creating the Codespace. Prometheus, Grafana and tracing export stay disabled for normal demo usage. Payments remain simulated.

## Development and checks

Run `npm ci`, `npm run generate`, `npm run lint`, `npm run typecheck`, and `npm run build`. With the seeded Docker stack running, set `DEMO_PASSWORD` in the host test process. For the signed replay test, use the same locally generated `SIMULATOR_WEBHOOK_SECRET` in Compose and the host test process. Run `npm test` and `npm run test:browser`. Install Chromium with `npx playwright install chromium`. `node tests/restart.mjs` restarts the local Compose services and verifies persistence. Run `npx tsx tests/payables-restart.ts` to check sessions, procurement, inventory, and payable records across a Compose restart. Browser screenshots default to `test-results/screenshots`. See the [Phase 1 acceptance record](docs/phase-1-acceptance.md), [Phase 2 acceptance record](docs/phase-2-acceptance.md) and [procurement configuration guide](docs/phase-2-procurement.md). For purchasing and inventory, see the [Phase 3 guide](docs/phase-3-purchasing.md) and [acceptance report](docs/phase-3-acceptance.md). See the [Phase 4 guide](docs/phase-4-payables.md) and [acceptance report](docs/phase-4-acceptance.md) for accounts payable and local simulation. See the [Phase 5 guide](docs/phase-5-analytics.md) and [acceptance report](docs/phase-5-acceptance.md) for executive analytics, reports, notifications, audit and the optional monitoring profile. Run `npx tsx tests/analytics-restart.ts` to include Phase 5 data in the Compose restart check.

## Architecture

- `apps/web` contains the Next.js App Router frontend, customized shadcn-style components using Radix, shared interaction patterns, and the same-origin REST proxy.
- `apps/api` contains the NestJS authentication, organization, procurement, purchasing, and accounts payable modules, request validation, structured logging, Swagger, Prisma, and BullMQ workers for account email and procurement notifications.
- PostgreSQL models global users, one-time account tokens, revocable sessions, and tenant-scoped organizations, memberships, departments, and invitations. Composite membership and department keys enforce organization boundaries. A partial unique index protects the organization owner slot. Transactional services use serializable isolation with bounded retries for concurrent changes.
- Mutations require the configured browser Origin and `X-OpsFlow-Request: 1`. Cookies are HTTP-only and SameSite=Lax. Passwords use scrypt, bearer credentials are stored as hashes, and Redis enforces throttling for authentication requests. Session rotation checks current expiry on bootstrap, and password reset revokes all sessions. Verification requires the registration password to prevent activation of a password chosen by another person.
- The [design system](docs/design-system.md) and [phase rules](AGENTS.md) apply to all future changes.

The [architecture diagram](docs/architecture.mmd) and [procure-to-pay workflow](docs/procure-to-pay.mmd) document the service boundaries and business flow.

## External integrations

Mailpit is the default local email sink. Configure `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD` and `MAIL_FROM` for a real SMTP provider. Use HTTPS with `COOKIE_SECURE=true` when deploying behind a TLS endpoint. Set `APP_ORIGIN` to the public origin.

For Google sign-in, configure `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` and register `APP_ORIGIN/api/auth/google/callback` as the redirect URI. Existing password accounts retain their sign-in method. Email and invitation records are saved before the delivery job is queued. If the queue is temporarily unreachable, request another link or resend the invitation.

Owner transfer, account linking and custom role definitions remain outside the workspace interface. See the procurement configuration guide for role access and the Phase 2 budget model.
