# Procurement and approval engine

Procurement lives inside the existing organization workspace. The API uses the same session cookies and origin checks as the people directory. The organization in the API path and the caller's current membership determine access. The workspace selector controls which organization the browser opens.

## Configure procurement

1. Create a department in the people directory and assign its employees and department manager. Give the people who can review financial requests the Finance Officer role.
2. Create a supplier. Add contacts, addresses, a tax identifier, payment terms and categories as needed. Add catalogue items with a SKU, unit, estimated price, currency and eligible suppliers.
3. Create a department budget with a fiscal period, currency and allocation.
4. Publish an approval workflow for that department and currency. Order the stages, choose the required role and select whether an approver must belong to the request department. A stage runs when the request total meets its minimum. Include a minimum-zero stage so every positive request has a review path.

The supplier directory supports searching, category and status filters, archive filters, sorting and pagination. Supplier names and provided tax identifiers are unique within each organization. SKU uniqueness is also tenant-scoped. An inactive, suspended or archived supplier cannot be used for a new submission. Existing requests retain supplier and catalogue references, and submitted snapshots preserve the original labels and amounts. Archived suppliers remain visible through the archive filter.

## Permissions

| Role or relationship | Operations |
| --- | --- |
| Any current member | Read suppliers and the catalogue, see personal notifications and track their own requests. |
| Requester | Create and submit for their assigned department, edit drafts and returned requests, and cancel those requests before final approval. An owner or administrator can request for any department. |
| Owner, administrator, procurement officer | Maintain supplier and catalogue records, and view organization requisitions. |
| Owner, administrator, finance officer | Create fiscal budgets, adjust allocations, and view all department budgets. Other members can view their assigned department's budgets. |
| Owner or administrator | Publish workflow versions, view procurement audit history through the API, and cancel eligible organization requests. |
| Assigned approval role | Decide the open stage for requests in the configured scope and view requests they previously decided. The requester is ineligible for every stage. |

Approval eligibility uses current membership. If role or department changes leave a pending stage without an eligible approver, an administrator can assign an eligible member through the employee directory. The requester or an administrator can also cancel the request before final approval.

## Financial model

Fiscal periods match a request's required delivery date. Period endpoints are inclusive, and periods cannot overlap for the same department and currency. A request uses one currency across its catalogue items, budget and approval rules. The system uses decimal strings in the API and PostgreSQL decimal columns. Each line is quantity times unit price, rounded half up to four decimal places. The request total is the sum of those rounded line totals.

| Event | Budget effect |
| --- | --- |
| Draft or draft edit | No reservation |
| Submission | Reserve the total after verifying that funds are available |
| Intermediate approval | Keep the reservation |
| Final approval | Move the reservation to committed |
| Rejection, request for changes or pending cancellation | Release the reservation |
| Resubmission | Recalculate from the current draft and reserve against its applicable budget |

Available funds equal allocated minus reserved, committed and spent. Phase 2 displays spent and preserves it in the accounting model. Posting expenditure and converting commitments to actual spend belong to the later purchase-order lifecycle. Phase 2 has no currency conversion. A budget allocation can be raised or lowered, with reserved, committed and spent amounts as its lower bound. For a different fiscal period or currency, create a new budget.

Reservation, request transitions, stage decisions, financial journal events and notification outbox writes share a serializable transaction. A serialization conflict is retried, and stale request revisions cannot advance the workflow. The database also checks nonnegative balances and prevents totals above the allocation.

## Approval history and notifications

Submission records the Submitted transition in the audit history and enters Pending approval in the same transaction. A request moves through matching stages in order. Rejection, request for changes and cancellation resolve the current submission. On resubmission, OpsFlow takes a new snapshot and uses the latest published version. Prior submissions retain their version, line items, justification, comments, decision makers and timestamps.

Publishing a workflow creates an immutable version. Open the latest version for a department and currency to use its rules as the starting point for a new version. Every pending request keeps its original version until it is resolved.

Notifications are delivered in the workspace. A PostgreSQL outbox records deliveries in the request transaction, and a BullMQ worker uses Redis to process them. Worker errors get exponential retries. Undelivered events remain in PostgreSQL and the dispatcher retries exhausted jobs after a cooldown. The delivery worker records each recipient only once per event. The requester receives status updates, and currently eligible reviewers receive alerts for newly opened stages that still need a decision. Read status is personal.

The owner and administrators can query append-only procurement events at `GET /api/organizations/:org/procurement/audit`. The audit stores action, entity, actor and relevant state or financial metadata. Supplier contact details and approval comments stay in their respective records.

## Local acceptance

Use the existing Docker Compose setup and seeded Phase 1 credentials. Procurement tests create separate synthetic organizations and verified users via Mailpit. Test records are retained in the local database for inspection. The [Phase 2 acceptance report](phase-2-acceptance.md) lists the checks and screenshots.
