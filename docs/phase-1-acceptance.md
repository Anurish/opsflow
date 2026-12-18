# Phase 1 acceptance

The local production stack runs at [OpsFlow](http://localhost:3000), with [Swagger](http://localhost:3000/api/docs) and the [Mailpit inbox](http://localhost:8025).

| Check | Local result |
| --- | --- |
| Docker startup and migrations | Web, API, PostgreSQL, Redis, and Mailpit reached healthy status. Both Prisma migrations applied. |
| Jest and Supertest | 5 tests passed against the live Docker API. They covered cookie flags, authentication, CSRF, invalid input, cross-tenant reads, writes and switches, department assignment, and role escalation. |
| Playwright and Mailpit | 3 Chromium scenarios passed. They covered registration, verification resend and consumption, login, reload, logout, password reset, organization onboarding and switching, invitations, employee department and role updates, and keyboard navigation. |
| Responsive layouts and accessibility | Playwright captured desktop, tablet, and mobile layouts. Tablet and mobile checks asserted viewport fit. Axe reported zero violations under the selected WCAG 2 and 2.1 A/AA rules on sign-in, desktop overview, and the mobile directory. |
| Restart and session lifecycle | The existing session, memberships, and department records survived a Compose restart. The API rejected a stale credential after rotation, revoked the rotated session during logout with its predecessor, and rejected an expired session. |
| Build and dependency checks | NestJS and Next.js production builds, lint, and TypeScript checks passed. Full and production-only npm audits reported zero vulnerabilities. |

## Screenshots

- [Desktop sign-in](screenshots/login-desktop.png)
- [Desktop overview](screenshots/overview-desktop.png)
- [Tablet employee directory](screenshots/employees-tablet.png)
- [Mobile employee directory in dark mode](screenshots/employees-mobile-dark.png)
- [Mobile overview in dark mode](screenshots/overview-mobile-dark.png)

The seeded workspaces are Northline Supply and Fieldwork Studio. The owner can switch between both. The seeded administrator and employee belong only to Northline Supply.

Mailpit was the verified email provider for this gate. Google OAuth and external SMTP are configurable and require provider credentials for live verification. See the [runtime configuration](../README.md#external-integrations) for setup.
