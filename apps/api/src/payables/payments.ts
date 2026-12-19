import { randomUUID } from 'node:crypto';
import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { outcomes } from '../observability/metrics';
import { jobContext } from '../observability/tracing';
import { Prisma } from '@prisma/client';
import type { z } from 'zod';
import { Database } from '../infrastructure';
import { membership } from '../rbac';
import { audit, key, match, paginate, result } from '../procurement/records';
import { Decimal, replayable } from '../purchasing/stock';
import { assertFinance, assertPayables, financeRoles } from './access';
import type { paymentInput, paymentList, retryInput, simulatedEvent } from './input';
import { payableInvoice } from './invoices';
import { PAYMENT_PROVIDER, type PaymentProvider, type ProviderTransaction } from './provider';

const attempts = { id: true, sequence: true, reference: true, status: true, reason: true, createdAt: true, completedAt: true,
  simulator: { select: { eventId: true, amount: true, currency: true, status: true } } } satisfies Prisma.PaymentAttemptSelect;
const paymentFields = { id: true, invoiceId: true, status: true, amount: true, currency: true, createdAt: true, reconciledAt: true,
  authorization: true, invoice: { select: { number: true, order: { select: { supplierName: true } } } },
  attempts: { select: attempts, orderBy: { sequence: 'desc' } } } satisfies Prisma.SupplierPaymentSelect;
const present = (payment: Prisma.SupplierPaymentGetPayload<{ select: typeof paymentFields }>) => ({ ...payment, simulated: true as const });
const pending = (status: string) => status === 'PENDING' || status === 'PROCESSING';

function assertFunds(invoice: { status: string; total: Prisma.Decimal; paid: Prisma.Decimal; held: Prisma.Decimal }, amount: Prisma.Decimal) {
  if (!payableInvoice(invoice.status)) throw new ConflictException('This invoice is not eligible for payment.');
  if (new Decimal(invoice.total).minus(invoice.paid).minus(invoice.held).lt(amount)) {
    throw new ConflictException('The payment exceeds the unreserved payable balance.');
  }
}

@Injectable()
export class Payments {
  constructor(private readonly db: Database, @Inject(PAYMENT_PROVIDER) private readonly provider: PaymentProvider) {}

  list(organizationId: string, actorId: string, query: z.output<typeof paymentList>) {
    return this.db.transaction(async tx => {
      assertPayables((await membership(tx, organizationId, actorId)).roles);
      const where: Prisma.SupplierPaymentWhereInput = { organizationId, invoiceId: query.invoiceId, status: query.status,
        OR: query.search ? [{ invoice: { number: match(query.search) } }, { invoice: { order: { supplierName: match(query.search) } } },
          { attempts: { some: { organizationId, reference: match(query.search) } } }] : undefined };
      const [items, total] = await Promise.all([
        tx.supplierPayment.findMany({ where, select: paymentFields, orderBy: [{ createdAt: query.order }, { id: 'asc' }], ...paginate(query) }),
        tx.supplierPayment.count({ where })
      ]);
      return result(items.map(present), total, query);
    });
  }

  authorize(organizationId: string, actorId: string, invoiceId: string, body: z.output<typeof paymentInput>) {
    return replayable(this.db, async tx => {
      assertFinance((await membership(tx, organizationId, actorId)).roles);
      const prior = await tx.supplierPayment.findUnique({ where: { organizationId_requestKey: { organizationId, requestKey: body.requestKey } },
        select: { ...paymentFields, simulationFailure: true } });
      if (prior) {
        if (prior.invoiceId !== invoiceId || !prior.amount.eq(body.amount) || prior.authorization !== body.reason || prior.simulationFailure !== body.simulateFailure) {
          throw new ConflictException('This payment key has already been used.');
        }
        return present(prior);
      }
      const invoice = await tx.supplierInvoice.findUniqueOrThrow({ where: key(organizationId, invoiceId),
        select: { id: true, currency: true, status: true, total: true, paid: true, held: true } });
      const amount = new Decimal(body.amount);
      assertFunds(invoice, amount);
      const payment = await tx.supplierPayment.create({ data: { organizationId, invoiceId, actorId, amount, currency: invoice.currency,
        requestKey: body.requestKey, authorization: body.reason, simulationFailure: body.simulateFailure }, select: { id: true } });
      await this.reserve(tx, organizationId, actorId, invoiceId, payment.id, amount, 1, body.reason);
      return present(await tx.supplierPayment.findUniqueOrThrow({ where: key(organizationId, payment.id), select: paymentFields }));
    });
  }

  retry(organizationId: string, actorId: string, id: string, { attemptId, reason }: z.output<typeof retryInput>) {
    return this.db.transaction(async tx => {
      assertFinance((await membership(tx, organizationId, actorId)).roles);
      const payment = await tx.supplierPayment.findUniqueOrThrow({ where: key(organizationId, id), select: {
        id: true, invoiceId: true, status: true, amount: true, attempts: { select: attempts, orderBy: { sequence: 'desc' }, take: 1 },
        invoice: { select: { status: true, total: true, paid: true, held: true } }
      } });
      const last = payment.attempts[0];
      if (!last || last.id !== attemptId || payment.status !== 'FAILED') throw new ConflictException('Only the latest failed payment attempt can be retried.');
      assertFunds(payment.invoice, payment.amount);
      await tx.supplierPayment.update({ where: key(organizationId, id), data: { status: 'PENDING', reconciledAt: null }, select: { id: true } });
      await this.reserve(tx, organizationId, actorId, payment.invoiceId, id, payment.amount, last.sequence + 1, reason);
      return present(await tx.supplierPayment.findUniqueOrThrow({ where: key(organizationId, id), select: paymentFields }));
    });
  }

  private async reserve(tx: Prisma.TransactionClient, organizationId: string, actorId: string, invoiceId: string, paymentId: string,
    amount: Prisma.Decimal, sequence: number, reason: string) {
    const id = randomUUID();
    await tx.paymentAttempt.create({ data: { ...jobContext(), id, organizationId, paymentId, sequence, reason, actorId, reference: 'SIM-' + id }, select: { id: true } });
    await tx.supplierInvoice.update({ where: key(organizationId, invoiceId), data: { held: { increment: amount }, revision: { increment: 1 } }, select: { id: true } });
    await audit(tx, organizationId, actorId, 'invoice', invoiceId, sequence === 1 ? 'payment_authorized' : 'payment_retried',
      { paymentId, attemptId: id, amount: amount.toString(), reason, simulated: true });
  }

  async process(organizationId: string, attemptId: string) {
    const attempt = await this.db.transaction(async tx => {
      const row = await tx.paymentAttempt.findUniqueOrThrow({ where: key(organizationId, attemptId), select: {
        status: true, reference: true, sequence: true, paymentId: true,
        payment: { select: { amount: true, currency: true, simulationFailure: true, actorId: true, invoiceId: true } }
      } });
      if (!pending(row.status)) return null;
      if (row.status === 'PENDING') {
        await tx.paymentAttempt.update({ where: key(organizationId, attemptId), data: { status: 'PROCESSING' }, select: { id: true } });
        await tx.supplierPayment.update({ where: key(organizationId, row.paymentId), data: { status: 'PROCESSING' }, select: { id: true } });
        await audit(tx, organizationId, row.payment.actorId, 'invoice', row.payment.invoiceId, 'payment_processing',
          { paymentId: row.paymentId, reference: row.reference, simulated: true });
      }
      return row;
    });
    if (!attempt) return null;
    return this.provider.submit({ organizationId, attemptId, reference: attempt.reference, currency: attempt.payment.currency,
      amount: attempt.payment.amount.toString(), simulateFailure: attempt.sequence === 1 && attempt.payment.simulationFailure });
  }

  async receive(organizationId: string, event: z.output<typeof simulatedEvent>) {
    const provider = await this.provider.lookup(organizationId, event.reference);
    if (!provider || provider.eventId !== event.eventId || provider.status !== event.status) {
      throw new NotFoundException('The simulator event is unavailable.');
    }
    return this.apply(organizationId, provider);
  }

  private apply(organizationId: string, provider: ProviderTransaction) {
    return replayable(this.db, async tx => {
      const attempt = await tx.paymentAttempt.findFirstOrThrow({ where: { organizationId, reference: provider.reference }, select: {
        id: true, status: true, paymentId: true,
        payment: { select: { invoiceId: true, amount: true, currency: true, actorId: true, status: true,
          invoice: { select: { total: true, paid: true, held: true, status: true } } } }
      } });
      const eventKey = { organizationId_eventId: { organizationId, eventId: provider.eventId } };
      if (await tx.paymentWebhook.findUnique({ where: eventKey, select: { eventId: true } })) return { ok: true, repeated: true };
      const { payment } = attempt;
      if (!pending(attempt.status) || !pending(payment.status) || !payment.amount.eq(provider.amount)
        || payment.currency !== provider.currency || !payableInvoice(payment.invoice.status) || payment.invoice.held.lt(payment.amount)) {
        throw new ConflictException('The simulator result does not match an active payment reservation.');
      }
      const success = provider.status === 'SUCCESSFUL';
      const paid = new Decimal(payment.invoice.paid).plus(payment.amount);
      if (success && paid.gt(payment.invoice.total)) throw new ConflictException('This result would overpay the invoice.');
      await tx.paymentWebhook.create({ data: { organizationId, eventId: provider.eventId, attemptId: attempt.id }, select: { eventId: true } });
      await tx.paymentAttempt.update({ where: key(organizationId, attempt.id), data: { status: provider.status, completedAt: new Date() }, select: { id: true } });
      await tx.supplierPayment.update({ where: key(organizationId, attempt.paymentId), data: { status: provider.status }, select: { id: true } });
      await tx.supplierInvoice.update({ where: key(organizationId, payment.invoiceId), data: {
        held: { decrement: payment.amount }, ...(success ? { paid, status: paid.eq(payment.invoice.total) ? 'PAID' : 'PARTIALLY_PAID' } : {}),
        revision: { increment: 1 }
      }, select: { id: true } });
      await audit(tx, organizationId, payment.actorId, 'invoice', payment.invoiceId, success ? 'payment_successful' : 'payment_failed',
        { reference: provider.reference, paymentId: attempt.paymentId, amount: provider.amount, currency: provider.currency, simulated: true },
        { audience: financeRoles }, { before: { status: payment.status, paid: payment.invoice.paid.toString() },
          after: { status: provider.status, paid: (success ? paid : payment.invoice.paid).toString() } });
      return { ok: true, repeated: false };
    }).then(result => {
      if (!result.repeated) outcomes.inc({ outcome: provider.status.toLowerCase() });
      return result;
    });
  }

  async reconcile(organizationId: string, actorId: string, id: string) {
    const initial = await this.db.transaction(async tx => {
      assertFinance((await membership(tx, organizationId, actorId)).roles);
      return tx.supplierPayment.findUniqueOrThrow({ where: key(organizationId, id), select: { amount: true, currency: true,
        attempts: { orderBy: { sequence: 'desc' }, take: 1, select: { id: true, reference: true } } } });
    });
    const attempt = initial.attempts[0];
    if (!attempt) throw new BadRequestException('The payment has no provider attempt.');
    const provider = await this.provider.lookup(organizationId, attempt.reference);
    if (!provider) throw new ConflictException('The simulator has no final result yet.');
    if (!initial.amount.eq(provider.amount) || initial.currency !== provider.currency) {
      throw new ConflictException('The simulator amount or currency does not match the payment.');
    }
    await this.apply(organizationId, provider);
    return this.db.transaction(async tx => {
      assertFinance((await membership(tx, organizationId, actorId)).roles);
      const payment = await tx.supplierPayment.findUniqueOrThrow({ where: key(organizationId, id), select: {
        ...paymentFields, attempts: { orderBy: { sequence: 'desc' }, select: attempts }
      } });
      if (payment.attempts[0]?.id !== attempt.id || payment.status !== provider.status) throw new ConflictException('The payment changed during reconciliation.');
      if (payment.reconciledAt) return present(payment);
      const reconciled = await tx.supplierPayment.update({ where: key(organizationId, id), data: { reconciledAt: new Date() }, select: paymentFields });
      await audit(tx, organizationId, actorId, 'invoice', payment.invoiceId, 'payment_reconciled', { paymentId: id, reference: provider.reference, simulated: true });
      return present(reconciled);
    });
  }
}
