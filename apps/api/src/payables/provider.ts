import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { Database } from '../infrastructure';
import { config } from '../config';
import { replayable, Decimal } from '../purchasing/stock';

export type TerminalPayment = 'SUCCESSFUL' | 'FAILED';
export type ProviderTransaction = { eventId: string; reference: string; amount: string; currency: string; status: TerminalPayment };
type Payout = { organizationId: string; attemptId: string; reference: string; amount: string; currency: string; simulateFailure: boolean };
export const PAYMENT_PROVIDER = Symbol('PAYMENT_PROVIDER');
export interface PaymentProvider {
  submit(input: Payout): Promise<ProviderTransaction>;
  lookup(organizationId: string, reference: string): Promise<ProviderTransaction | null>;
}

const secret = config.SIMULATOR_WEBHOOK_SECRET || randomBytes(32).toString('hex');
const signature = (body: Buffer, timestamp: string) => createHmac('sha256', secret).update(timestamp + '.').update(body).digest();
export function signSimulator(body: Buffer) {
  const timestamp = String(Math.floor(Date.now() / 1000));
  return { timestamp, digest: signature(body, timestamp).toString('hex') };
}
export function verifySimulator(body: Buffer, timestamp: string, digest: string) {
  if (!/^\d{10}$/.test(timestamp) || !/^[0-9a-f]{64}$/i.test(digest)
    || Math.abs(Date.now() / 1000 - Number(timestamp)) > 300
    || !timingSafeEqual(signature(body, timestamp), Buffer.from(digest, 'hex'))) {
    throw new UnauthorizedException('Invalid simulator signature or timestamp.');
  }
}

const fields = { eventId: true, reference: true, amount: true, currency: true, status: true } as const;

@Injectable()
export class LocalPaymentSimulator implements PaymentProvider {
  constructor(private readonly db: Database) {}

  submit(input: Payout) {
    return replayable(this.db, async tx => {
      const { organizationId, attemptId, reference, amount, currency, simulateFailure } = input;
      const where = { organizationId_attemptId: { organizationId, attemptId } };
      const record = await tx.simulatorTransaction.findUnique({ where, select: fields }) ??
        await tx.simulatorTransaction.create({ data: { organizationId, attemptId, reference, amount, currency,
          status: simulateFailure ? 'FAILED' : 'SUCCESSFUL' }, select: fields });
      if (record.reference !== reference || record.currency !== currency || !new Decimal(record.amount).eq(amount)) {
        throw new Error('Simulator idempotency mismatch.');
      }
      if (record.status !== 'SUCCESSFUL' && record.status !== 'FAILED') throw new Error('Invalid simulator outcome.');
      return { ...record, status: record.status, amount: record.amount.toString() };
    });
  }

  async lookup(organizationId: string, reference: string) {
    const record = await this.db.simulatorTransaction.findFirst({ where: { organizationId, reference }, select: fields });
    if (!record || (record.status !== 'SUCCESSFUL' && record.status !== 'FAILED')) return null;
    return { ...record, status: record.status, amount: record.amount.toString() };
  }
}
