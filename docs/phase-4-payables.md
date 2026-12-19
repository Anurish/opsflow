# Accounts payable and simulated supplier payments

Accounts payable adds invoice matching and settlement to the existing purchase order, receiving, stock and budget workflows.

## Record and match an invoice

1. Open Supplier invoices and select an issued purchase order. Identify the supplier invoice, dates, currency, tax, discount and billed lines. An invoice number is unique per supplier and organization, with case and Unicode normalization. The order currency and approved line identifiers are fixed.
2. Attach the supplier PDF while the invoice is draft or disputed. Uploads are limited to five PDFs of up to 4 MB each. OpsFlow downloads the bytes as an attachment through the authenticated invoice endpoint. The private object interface uses opaque keys with a PostgreSQL-backed local adapter, so the metadata and bytes commit together. An S3 implementation can use the same keys and private reads, with its own staging and cleanup behavior.
3. Run three-way matching. Goods evidence comes from accepted receipt quantities. Service evidence comes from an explicit service acceptance recorded on the order by purchasing staff. Historic service receipt quantities need a separate acceptance record before becoming billable. The acceptance can attest quantities already recorded and preserves the historical receiving total. Partial invoices are limited by previously matched or approved invoices against the same line.
4. A mismatch becomes disputed. Correct the invoice or record the missing acceptance, then run matching again. A finance officer can authorize a price or tax variance with a reason. Finance cannot override missing evidence, duplicate billing or excessive billed quantities. Unapproved lines and wrong currency are rejected at entry.
5. A finance officer approves the matched invoice with a reason. Organizations define unit price and tax tolerances per currency. Defaults require exact prices and zero tax.

A draft claims no quantity. Matching and finance exception review claim quantities until the invoice is cancelled or reversed. Each matching report records the order quantity and price, accepted receipt or service quantity, quantities claimed by other invoices, billed quantity and price, and any discrepancies. Review and payment activity is auditable.

## Budgets, liabilities and reversal

Invoice approval recognizes the invoice total after tax and discounts as actual spend. For each billed line, OpsFlow computes the difference between the previous and new cumulative approved quantities valued at the order price. That amount is released from committed funds. Cumulative line rounding at four decimal places avoids allocating fractions twice across partial invoices. An invoice with an additional cost requires available budget. Eligible accepted quantities that have not been invoiced remain committed after purchase order closure.

Approved unpaid amounts remain in accounts payable. Open, overdue and pending settlement totals use the invoice currency and are shown separately. A successful simulated settlement reduces the payable and never posts spend again. Failed settlements release only the payment hold.

Finance can cancel an unapproved invoice or reverse recognition for an approved invoice with no successful or active payments. Reverse recognized invoices in reverse posting order for each purchase order. Reversal writes the opposite spend and commitment entries and keeps the original invoice, financial entries, and payment history. Refunds and reversals of settled cash are outside this phase.

## Simulated settlements

Finance authorizes all or part of the available balance, with a reason. The local simulator can succeed or fail its first attempt. A failed payment can be retried with a new attempt under the same payment, as long as the payable still has room. The successful result is idempotent. Payable holds, attempts and provider events survive restarts. Reconciliation compares the latest internal attempt with the simulator's persisted reference, currency, amount and outcome.

`SIMULATOR_WEBHOOK_SECRET` is optional and accepts a value of at least 32 characters. Set a private value in the local environment for repeatable external simulator webhook tests. With an empty setting, the API generates a process-local secret and the built-in worker still signs simulated events. The callback uses a timestamped signature over the original body, verifies it before processing, and records each provider event once. The local simulator contract is independent from the future provider's webhook and authentication scheme.

The provider interface separates idempotent submission from transaction lookup. A future RazorpayX adapter would map attempt IDs to payout idempotency keys and associate provider transaction IDs with status lookups. Its sandbox calls and signature verification would use the provider's own contracts. [RazorpayX payouts API](https://razorpay.com/docs/api/x/payouts) · [Razorpay webhook guidance](https://razorpay.com/docs/webhooks)

All payments are local simulations. OpsFlow sends no funds and stores no beneficiary bank data in this phase.

## Permissions

Owners, administrators and finance officers can view accounts payable, create invoice drafts and add PDFs. Finance officers authorize invoices, financial exceptions, reversals, and simulated payments. Owners and administrators configure matching policies. Purchasing staff record service acceptance on orders. Each operation checks current tenant membership and role on the server.

See the [acceptance report](phase-4-acceptance.md) for verification and screenshots.
