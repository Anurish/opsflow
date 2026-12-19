# Phase 2 acceptance

The production Compose stack serves the [OpsFlow workspace](http://localhost:3000/app), [API health](http://localhost:3000/api/health) and [Mailpit](http://localhost:8025). The tests used synthetic organizations, verified accounts, suppliers, catalogue items and budgets on the local stack.

| Check | Local result |
| --- | --- |
| Docker and migration | All five Compose services ran. PostgreSQL, Redis, API and web passed their health checks, and Mailpit returned HTTP 200. PostgreSQL applied `202612190001_procurement` after both Phase 1 migrations. Before and immediately after deployment, the database held 28 users, 11 organizations and 12 departments. |
| API integration | 12 Jest tests passed across the foundation and procurement suites. Procurement coverage included multiple lines, exact decimal rounding, manager and threshold-based finance decisions, commitment on final approval, release on rejection and cancellation, insufficient funds, simultaneous submissions and decisions, tenant isolation, self-approval, and workflow history across edits and resubmission. |
| Procurement notifications | The live BullMQ worker delivered approval alerts and request-status updates. Tests checked one notification per event and recipient, as well as independent read status when a requester and reviewer shared an event. Worker retry and outbox recovery use the durable event record. A prolonged Redis outage was outside the verification run. |
| Procurement browser flow | Chromium verified supplier and catalogue creation, budget creation, workflow publishing, an employee draft and submission, sequential manager and finance approvals, the resulting USD 120.25 commitment, and notification read status. Escape returned focus to the supplier editor trigger. |
| Phase 1 browser regression | All five existing Chromium scenarios passed, including public navigation, account verification, password reset, invitation acceptance, organization switching, and responsive workspace navigation. The public-site scenario timed out during the last combined run and passed on an isolated retry against the same build. |
| Restart persistence | A Compose restart preserved existing sessions and Phase 1 records, and the session rotation, revocation and expiry checks passed. Phase 2 retained a pending request, its reservation and approval snapshot, audit history, and notification read state. The restored request advanced to Approved and committed USD 75.045. |
| Production builds and static checks | Both production Docker images built successfully. Host lint and TypeScript checks passed. Full and production-only npm audits reported zero vulnerabilities. |

## Screenshots

The screenshots use synthetic data. Manual inspection covered desktop (1440 px), tablet (820 px), and dark mobile (390 px) layouts. The browser detected no horizontal viewport overflow and axe reported zero violations under the selected WCAG 2 and 2.1 A/AA rules on these pages.

- [Supplier details on desktop](screenshots/phase-2/supplier-desktop.png)
- [Workflow configuration on desktop](screenshots/phase-2/workflows-desktop.png)
- [Submitted request and approval timeline on desktop](screenshots/phase-2/request-desktop.png)
- [Committed funds on the tablet budget dashboard](screenshots/phase-2/budgets-tablet.png)
- [Approved request on mobile in dark mode](screenshots/phase-2/request-mobile-dark.png)

## Scope

Budgets use the required delivery date to select the fiscal period. Funds are reserved during approval, released on a negative outcome or cancellation, and committed on approval. Spend posting belongs to the later purchase-order lifecycle. Procurement notifications are in-app. Workflow rules apply per department and currency, with current role and department membership determining approval eligibility.

See the [procurement guide](phase-2-procurement.md) for configuration, permissions and accounting behavior.
