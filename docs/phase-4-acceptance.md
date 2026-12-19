# Phase 4 acceptance

The local production stack serves the [accounts payable workspace](http://localhost:3000/app/accounts-payable), [API health](http://localhost:3000/api/health), and [Mailpit](http://localhost:8025). Acceptance uses synthetic organizations, supplier invoices and simulated settlements.

| Check | Local result |
| --- | --- |
| Docker and migration | The NestJS and Next.js production images built. All five Compose services became healthy. PostgreSQL applied `202612190003_accounts_payable` after the four existing migrations. Before and after deployment, row counts matched for 114 users, 54 organizations, 44 requisitions, 13 orders, 17 receipts and 23 stock movements. Existing commitments stayed at 2063.1050 and spend stayed at 0.0000 before test postings. |
| API integration | All 21 tests passed across four suites. Coverage included rejected quantities and prices, service acceptance, simultaneous invoice matching, repeated and competing payment requests, signed webhook replay, simulator retry and reconciliation, posting and reversal, secure PDF downloads, and tenant boundaries. |
| Browser workflows | All eight Chromium scenarios passed across the regression run and focused selector reruns. The Phase 4 flow submitted and approved a requisition, issued and received the purchase order, attached the invoice PDF, matched and approved the invoice, and settled it with simulated USD 30 and USD 50 payments. The payable reached zero, reconciliation succeeded, and the budget recorded USD 80 spent. |
| Restart persistence | One Compose restart preserved Phase 1 sessions, Phase 2 approval records and reservations, Phase 3 orders and stock movements, and Phase 4 invoice recognition, partial settlement, payment keys and simulator records. Replaying authorization did not add a payout, reconciliation succeeded after restart, and the restored invoice showed USD 20 paid and USD 30 outstanding. |
| Static and dependency checks | Lint, workspace and test TypeScript checks, and both production builds passed. Full and production-only npm audits returned zero findings. Phase 4 added no package dependencies. |

## Screenshots

I inspected these captures at 1440 px and 390 px. The browser checks found no horizontal viewport overflow and axe reported zero violations under the selected WCAG 2 and 2.1 A/AA rules on the captured pages.

- [Three-way matching on desktop](screenshots/phase-4/matching-desktop.png)
- [Settled invoice on mobile in dark mode](screenshots/phase-4/settled-invoice-mobile-dark.png)
- [Recognized expenditure on the desktop budget dashboard](screenshots/phase-4/budget-spend-desktop.png)

## Scope

The only payment adapter exercised is the local simulator. Issued purchase orders and accepted delivery or service quantities control invoice matching. Invoice approval recognizes expenditure. The simulator records payable settlement independently. Refunds, live-provider credentials and live transfers are outside this phase. The [accounts payable guide](phase-4-payables.md) explains configuration, review, reconciliation and reversal.
