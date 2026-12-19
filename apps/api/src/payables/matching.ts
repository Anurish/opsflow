import { Prisma } from '@prisma/client';
import { Decimal } from '../purchasing/stock';

export const recognized = ['APPROVED', 'PARTIALLY_PAID', 'PAID'] as const;
export const claims = ['MATCHED', ...recognized] as const;
export const moneyRound = (amount: Prisma.Decimal) => amount.toDecimalPlaces(4, Decimal.ROUND_HALF_UP);

type Line = { position: number; name: string; sku: string; kind: 'PRODUCT' | 'SERVICE'; ordered: Prisma.Decimal;
  received: Prisma.Decimal; claimed: Prisma.Decimal; approvedPrice: Prisma.Decimal; quantity: Prisma.Decimal; price: Prisma.Decimal };
type Policy = { priceTolerance: Prisma.Decimal; taxTolerance: Prisma.Decimal };
export type Issue = 'missing_evidence' | 'quantity' | 'duplicate_billing' | 'price' | 'unauthorized_tax';

export function matchInvoice(lines: Line[], tax: Prisma.Decimal, policy: Policy) {
  const rows = lines.map(line => {
    const eligible = new Decimal(line.received).minus(line.claimed);
    const issues: Issue[] = [];
    if (line.received.isZero()) issues.push('missing_evidence');
    else if (line.quantity.gt(line.received) || line.quantity.gt(line.ordered)) issues.push('quantity');
    else if (line.quantity.gt(eligible)) issues.push('duplicate_billing');
    if (new Decimal(line.price).minus(line.approvedPrice).abs().gt(policy.priceTolerance)) issues.push('price');
    return { position: line.position, name: line.name, sku: line.sku, kind: line.kind,
      ordered: line.ordered.toString(), received: line.received.toString(), previouslyBilled: line.claimed.toString(),
      eligible: eligible.toString(), billed: line.quantity.toString(), orderedPrice: line.approvedPrice.toString(),
      billedPrice: line.price.toString(), issues };
  });
  const issues: Issue[] = tax.gt(policy.taxTolerance) ? ['unauthorized_tax'] : [];
  const all = [...issues, ...rows.flatMap(line => line.issues)];
  return { rows, issues, blocked: all.some(issue => issue === 'missing_evidence' || issue === 'quantity' || issue === 'duplicate_billing'),
    matched: all.length === 0, priceTolerance: policy.priceTolerance.toString(), taxTolerance: policy.taxTolerance.toString() };
}
