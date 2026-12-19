# Analytics and monitoring

## Reporting and permissions

**Overview** combines pending requisitions, approval assignments, orders, deliveries, stock alerts, finance figures and workspace activity. **Reports** exposes the measures permitted by the current membership. **Audit history** is available to organization owners and administrators. All three areas use the current workspace and validate the current organization membership on each request.

- Organization owners, administrators and finance officers can see organization-wide expenditure, budget and payable totals.
- Other members can see current balances for their own department. Requisition counts follow the requisition read policy, and the approval counter includes only open stages the current user can decide.
- Purchasing staff get supplier delivery performance. Approved-run cycle times follow requisition visibility. Inventory reports require inventory access. The recent activity feed shows all tenant events to owners and administrators and each user's own events to other members.
- Dates are inclusive UTC calendar days. The requisition and order overview measures use creation dates, approvals use stage opening dates, and activity uses event dates. The monthly spending and supplier expenditure reports use posting dates. Supplier delivery performance uses issue dates, approval cycle time uses the final approval date, and payable ageing uses current outstanding balances and invoice due dates. Payments are grouped by payment creation date and use the current transaction outcome. Budget balances are current snapshots for the fiscal periods overlapping the selected dates.
- Department and supplier filters apply when the underlying measure has that relationship. Budgets support department and fiscal periods, and stock levels represent the current warehouse balance. Stock movements can be filtered by movement date. The overview charts show the latest 12 reported months per chosen currency and up to 12 department and currency groups. The linked reports provide pagination.
- Expenditure sums the auditable recognition and reversal postings. Cash settlement affects the payable balance and payment reports. The API keeps decimal values as decimal strings, and each currency stays separate. Client-side chart geometry merely scales those values for display. Payable ageing buckets are current, 1–30, 31–60, 61–90 and over 90 days past due.
- An order is counted as fully accepted when all ordered line quantities were accepted. On-time acceptance compares the latest positive goods receipt or service acceptance with the promised delivery date. Outstanding deliveries count issued or partially received orders with a quantity still open for delivery.

CSV and PDF use the same tenant-scoped query, filters and ordering as the report screen. CSV exports quote each field and neutralize spreadsheet formulas in text values. Exports have a 2,000-row limit with an actionable error when the selection is larger.

## Notification and audit delivery

The existing PostgreSQL outbox and BullMQ worker create one durable inbox row per tenant, event and user. Successful persistence triggers a Redis message to API instances and a Socket.IO refresh signal for the intended connected users. The browser uses the same-origin Socket.IO endpoint at `/api/realtime` with no trailing slash. Connections check the configured browser origin, HTTP-only session and organization membership. The server checks session and membership again before publishing to each local socket. The client refreshes its unread count and inbox when it reconnects or regains focus, and checks periodically if disconnected. Record links follow current read permissions.

Use the top-bar bell to open the notification centre. Marking a notification as read persists the update across tabs and subsequent sessions. BullMQ retries failed work with backoff and the outbox dispatcher revisits unfinished events.

Audit history records actors, entities, actions, timestamps and selected before and after values for new changes. Older events retain their original timestamps and safe event details. The views omit free-form notes, attachment contents, credentials, provider references and any values outside the audit allowlist. The audit API offers read access with filters for date, actor ID, entity and action, and a search across actors, actions and record IDs.

## Optional local monitoring

Add these settings to the ignored local `.env` to enable monitoring. Set a strong local Grafana password before starting the profile.

```dotenv
METRICS_ENABLED=true
GRAFANA_ADMIN_PASSWORD=
```

Start the optional profile with `docker compose --profile monitoring up -d --wait`. Open Grafana at [http://localhost:3001/d/opsflow-operations](http://localhost:3001/d/opsflow-operations) and sign in as `opsflow` using the configured password. Grafana provisions its OpsFlow dashboard and Prometheus data source at startup. Grafana is bound to localhost, and Prometheus at `http://prometheus:9090` and the API exporter at `http://api:9464/metrics` are on the Compose network. The public API does not mount the metrics listener. Provisioning uses Grafana's [file provisioning](https://grafana.com/docs/grafana/latest/administration/provisioning/).

Run `node --env-file=.env tests/monitoring.mjs` after exercising notification jobs and successful and failed simulated payments to verify live metrics through Grafana. The same signals can be queried directly on the internal Prometheus service with `docker compose exec -T prometheus wget -qO - http://127.0.0.1:9090/-/ready`.

The dashboard covers API traffic, error percentages and p95 latency, BullMQ depth and job outcomes, PostgreSQL and Redis readiness, completed OpenTelemetry spans and applied simulator outcomes. `/api/health/live` checks API liveness and `/api/health` checks PostgreSQL and Redis readiness. The metrics listener is disabled by default. To return to ordinary startup, stop Grafana and Prometheus, set `METRICS_ENABLED=false` and run `docker compose up -d --wait`.

API logs include a generated `X-Request-Id`. Audit writes, notification jobs and payout attempts persist that correlation ID when available. OpenTelemetry instruments API requests, Prisma/database operations and async jobs. Metrics include span counts. Set `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` only when an OTLP HTTP trace collector is available. The optional monitoring profile provides metrics storage and dashboards. Trace storage requires a collector endpoint.
