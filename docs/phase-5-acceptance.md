# Phase 5 acceptance

Verified locally on Windows with Docker Compose, PostgreSQL 16, Redis 7, Mailpit, Chromium via installed Chrome, Prometheus 3.17.0 and Grafana 13.4.0. The workspace started from Phase 4 checkpoint `d594895021c6`. All workflow and screenshot data is synthetic.

## Recorded verification

- Five Jest suites passed all 25 integration tests. They covered exact financial and stock totals, separated USD/EUR budget balances, report filters and exports, authorization and tenant boundaries, socket recipient isolation, missed notifications, audit redaction and audit immutability. The tests also checked that a payment job retained its initiating request’s correlation ID.
- The focused Phase 5 Chromium test passed on the final build. It received an approval notification in the open inbox, refreshed the unread count and confirmed the read state. It also covered keyboard access, desktop/tablet/mobile layouts and CSV/PDF downloads. Axe reported no violations for tested Phase 5 screens, and the screenshots below were visually inspected.
- Eight Phase 1–4 Chromium browser regressions passed.
- Workspace lint and TypeScript checks passed. Both production images built successfully from the final application sources.
- The Phase 5 restart check ran the existing session, procurement, purchasing and payable restart tests across a PostgreSQL, Redis, API and web restart. It verified that notification read state, dashboard totals, aged payables and audit history persisted alongside prior records.
- Migration `202612190004_analytics_monitoring` was deployed against the existing database. Before and after counts matched for 75 organizations, 65 requisitions, 24 purchase orders and 10 supplier invoices. The migration adds indexes and nullable columns.
- Ordinary startup ran the application, PostgreSQL, Redis and Mailpit. Enabling the optional monitoring profile started Prometheus and Grafana. Docker health checks passed.
- The provisioned Grafana dashboard queried the local Prometheus data source. Live samples included API request counts, PostgreSQL and Redis readiness, depth for all three BullMQ queues, HTTP/database/background-job span families, and successful and failed simulated payments. An unauthenticated Grafana dashboard API request returned 401, and the public API metrics path returned 404.
- The fixture recognized USD 25 in expenditure on a USD 50 order. It retained USD 25 committed and USD 1,050 available after raising the allocation to USD 1,100. A USD 10 simulated settlement left USD 15 outstanding. A separate USD 5 failure left that balance unchanged. The warehouse held two accepted units and reported low stock at a threshold of three.
- Playwright downloaded the ageing report in CSV and PDF. The CSV and text extracted independently from the PDF both showed one USD invoice with USD 15 outstanding in the 31–60-day bucket. The PDF included the report title, all five ageing buckets and page numbering.
- Dependency lists resolved successfully. Both the full advisory audit and the production-only advisory audit reported zero vulnerabilities.

## Screenshots

- [Operations dashboard, desktop](screenshots/phase-5/operations-desktop.png)
- [Operations dashboard, mobile dark](screenshots/phase-5/operations-mobile-dark.png)
- [Accounts payable ageing report, tablet](screenshots/phase-5/reports-tablet.png)
- [Audit history with changes, desktop](screenshots/phase-5/audit-desktop.png)
- [Live notification centre, mobile dark](screenshots/phase-5/notifications-mobile-dark.png)
- [Grafana with live samples, desktop](screenshots/phase-5/grafana-desktop.png)

## Local endpoints

- OpsFlow runs at [http://localhost:3000](http://localhost:3000).
- API readiness runs at [http://localhost:4000/api/health](http://localhost:4000/api/health).
- Grafana runs at [http://localhost:3001/d/opsflow-operations](http://localhost:3001/d/opsflow-operations). Sign in as `opsflow` with the password in the local `.env`.
- Prometheus and the metrics listener are available to the monitoring network at `http://prometheus:9090` and `http://api:9464/metrics`.

## Limits

Reports cap each export at 2,000 rows and preserve the original currency. The dashboard uses current budget and stock balances and the documented reporting dates for historical events. Pre-Phase-5 audit entries may lack before/after values and correlation IDs. Trace export requires a separate OTLP HTTP collector. The local check verified live instrumentation and span counts in Prometheus. npm reports that the installed `prom-client` package has a successor.
