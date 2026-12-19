# Phase 3 acceptance

The local production stack serves the [workspace](http://localhost:3000/app), [health endpoint](http://localhost:3000/api/health), and [Mailpit](http://localhost:8025). Acceptance uses separate synthetic organizations and verified accounts.

| Check | Local result |
| --- | --- |
| Docker and migration | The production web and API builds completed, and Compose reported all services ready. The additive migration `202612190002_purchasing_inventory` followed the two foundation migrations and the Phase 2 procurement migration. Counts immediately before and after deployment matched: 64 users, 29 organizations, 9 suppliers, 12 requisitions, 10 approval runs, and 535.5450 across existing committed balances. |
| API integrations | All 16 tests passed across the foundation, procurement and purchasing suites. The four focused purchasing tests also passed on the final API image, including the approved-unit check. Coverage included duplicate order conversion, partial and final receiving, damaged and rejected quantities, duplicate and concurrent receipts, atomic transfers, negative-stock protection, low-stock alerts, budget release and tenant isolation. |
| Browser workflows | The purchasing scenario passed, as did the six existing foundation and procurement scenarios. The browser approved a USD 150 order, downloaded its PDF, recorded partial and final deliveries, opened the mobile receipt, and reviewed low stock. Closure released USD 50 and left USD 100 committed. The procurement scenario also passed after the mobile table correction. |
| Restart persistence | A single Compose restart preserved Phase 1 sessions and departments, Phase 2 approvals and reservations, and Phase 3 purchase orders, goods receipts, commitments, stock balances and movement history. Replaying the saved receipt did not add stock. A subsequent receipt completed the order, and closure released USD 10.005. |
| Dependency and static checks | Host lint and TypeScript checks passed. Full and production-only npm audits reported zero vulnerabilities. PDFKit generates the downloadable files with the project's existing Geist fonts. |

## Screenshots

I inspected the final captures at 1440 px, 820 px, and 390 px. The browser found no horizontal viewport overflow. Axe reported zero violations under the selected WCAG 2 and 2.1 A/AA rules on the captured pages. The mobile receipt action was in the viewport and Escape returned focus to it.

- [Partially received purchase order on desktop](screenshots/phase-3/order-desktop.png)
- [Inventory and low-stock threshold on tablet](screenshots/phase-3/inventory-tablet.png)
- [Final receipt history on mobile in dark mode](screenshots/phase-3/receipt-mobile-dark.png)

## Scope

Orders are issued inside OpsFlow. Sending the PDF to a supplier is manual. Damaged and rejected quantities consume the ordered quantity, so replacements require a separate approved request. Phase 3 tracks accepted value and commitments. Invoice matching and expenditure posting are outside this phase.

See the [Phase 3 guide](phase-3-purchasing.md) for operating procedures, permissions and accounting semantics.
