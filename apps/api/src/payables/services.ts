import { BadRequestException, ConflictException, ForbiddenException, Injectable } from '@nestjs/common';
import type { z } from 'zod';
import { Database } from '../infrastructure';
import { membership } from '../rbac';
import { audit, key, managesRecords } from '../procurement/records';
import { Decimal } from '../purchasing/stock';
import { today, type serviceInput } from './input';
import { moneyRound } from './matching';

const fields = { id: true, position: true, reference: true, quantity: true, acceptedOn: true, reason: true } as const;

@Injectable()
export class ServiceAcceptances {
  constructor(private readonly db: Database) {}

  record(organizationId: string, actorId: string, orderId: string, input: z.output<typeof serviceInput>) {
    return this.db.transaction(async tx => {
      const actor = await membership(tx, organizationId, actorId);
      if (!managesRecords(actor.roles)) throw new ForbiddenException('Only purchasing staff can accept services.');
      const order = await tx.purchaseOrder.findUniqueOrThrow({ where: key(organizationId, orderId), select: {
        status: true, issuedAt: true, approval: { select: { requisition: { select: { requesterId: true } } } }, lines: { select: { position: true, kind: true, item: { select: { kind: true } },
          accepted: true, rejected: true, damaged: true, quantity: true, unitPrice: true } }
      } });
      if (!order.issuedAt || order.status === 'CANCELLED') throw new ConflictException('The order cannot accept services.');
      if (input.acceptedOn > today() || input.acceptedOn.toISOString().slice(0, 10) < order.issuedAt.toISOString().slice(0, 10)) {
        throw new BadRequestException('Enter a service acceptance date between issuance and today.');
      }
      const line = order.lines.find(candidate => candidate.position === input.position);
      if (!line || (line.kind ?? line.item.kind) !== 'SERVICE') throw new BadRequestException('Select an approved service line.');
      const where = { organizationId, orderId, position: input.position };
      const previous = await tx.serviceAcceptance.aggregate({ where, _sum: { quantity: true } });
      const quantity = new Decimal(input.quantity);
      const evidenced = new Decimal(previous._sum.quantity ?? 0).plus(quantity);
      const accepted = Decimal.max(evidenced, line.accepted);
      if (accepted.plus(line.damaged).plus(line.rejected).gt(line.quantity)
        || (order.status === 'CLOSED' && accepted.gt(line.accepted))) {
        throw new ConflictException('Service acceptance exceeds the eligible order quantity.');
      }
      const event = await tx.serviceAcceptance.create({ data: { ...where, quantity, reference: input.reference,
        referenceKey: input.reference.normalize('NFKC').toUpperCase(), acceptedOn: input.acceptedOn, reason: input.reason, actorId }, select: fields });
      if (accepted.gt(line.accepted)) {
        await tx.purchaseOrderLine.update({ where: { organizationId_orderId_position: where }, data: { accepted }, select: { position: true } });
        const lines = order.lines.map(candidate => candidate.position === line.position ? { ...candidate, accepted } : candidate);
        const receivedValue = lines.reduce((sum, candidate) => sum.plus(moneyRound(new Decimal(candidate.accepted).times(candidate.unitPrice))), new Decimal(0));
        const complete = lines.every(candidate => new Decimal(candidate.accepted).plus(candidate.damaged).plus(candidate.rejected).eq(candidate.quantity));
        await tx.purchaseOrder.update({ where: key(organizationId, orderId), data: {
          receivedValue, revision: { increment: 1 }, status: complete ? 'RECEIVED' : 'PARTIALLY_RECEIVED'
        }, select: { id: true } });
      }
      await audit(tx, organizationId, actorId, 'purchase_order', orderId, 'service_accepted',
        { acceptanceId: event.id, position: line.position, reference: event.reference, quantity: quantity.toString(), reason: input.reason },
        { requesterId: order.approval.requisition.requesterId, audience: ['PROCUREMENT_OFFICER', 'FINANCE_OFFICER', 'OWNER', 'ADMIN'] },
        { before: { quantity: line.accepted.toString() }, after: { quantity: accepted.toString() } });
      return event;
    });
  }
}
