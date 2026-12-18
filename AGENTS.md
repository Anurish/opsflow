# OpsFlow development rules

- Keep the Next.js frontend and the NestJS modular monolith in the existing npm workspace. Add business capabilities under API feature modules and share infrastructure through explicit interfaces.
- Use strict TypeScript, small controllers, narrow Prisma selections, and readable service methods. Preserve API contracts and existing data unless the phase explicitly changes them.
- Authenticate from HTTP-only cookies. Authorize every tenant operation on the server against current membership. Treat route IDs as untrusted. Scope all tenant queries and relationships by organization ID, including within transactions. Privilege grants and owner changes require explicit policy and regression tests.
- Store credentials outside Git. Hash passwords and bearer tokens. Validate inputs, enforce browser origin checks, and keep personal information and tokens out of logs.
- Follow [the OpsFlow design system](docs/design-system.md) in every phase. Check keyboard operation, focus, empty and failure states, and desktop, tablet, and mobile layouts.
- Commit forward-only Prisma migrations. Never edit an applied migration, reset a shared database, or backfill data without a reviewed transaction and recovery plan. Add indexes and tenant-qualified foreign keys with new tenant relationships.
- Every phase requires actual Docker health, relevant browser and integration flows, negative authorization checks, restart persistence, responsive screenshot inspection, lint, types, dependency checks, and production builds. Record real results and blockers before declaring a phase complete.
- Keep changes within the current phase. Preserve prior behavior and test migrations against existing data before introducing breaking changes.
