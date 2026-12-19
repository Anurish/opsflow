import type { Option } from './procurement-data';

export type Warehouse = Option & { code: string; address: string; active: boolean };
export type PurchasingContext = { purchase: boolean; receive: boolean; inventory: boolean; warehouses: boolean };
export type OrderStatus = 'DRAFT' | 'ISSUED' | 'PARTIALLY_RECEIVED' | 'RECEIVED' | 'CLOSED' | 'CANCELLED';
export const orderStatuses: Record<OrderStatus, string> = {
  DRAFT: 'Draft', ISSUED: 'Issued', PARTIALLY_RECEIVED: 'Partially received', RECEIVED: 'Received', CLOSED: 'Closed', CANCELLED: 'Cancelled'
};
export type Order = { id: string; requisitionId: string; number: string; supplierId: string; supplierName: string; departmentName: string; deliveryDate: string;
  warehouseId: string; shipToName: string; shipToAddress: string; paymentTerms: string; total: string; receivedValue: string; releasedValue: string;
  currency: string; status: OrderStatus; revision: number; createdAt: string; issuedAt: string | null };
export type Eligible = { id: string; supplier: Option; department: Option; requesterName: string; currency: string; total: string; deliveryDate: string };
export type OrderLine = { position: number; name: string; sku: string; unit: string; stockTracked: boolean; kind: 'PRODUCT' | 'SERVICE'; quantity: string; unitPrice: string;
  total: string; accepted: string; damaged: string; rejected: string; outstanding: string };
export type OrderDetail = Order & { lines: OrderLine[];
  permissions: { issue: boolean; close: boolean; cancel: boolean; receive: boolean; acceptService: boolean };
  serviceAcceptances: { id: string; position: number; reference: string; acceptedOn: string; quantity: string; reason: string }[];
  history: { id: string; action: string; createdAt: string; details: { reason?: string; reference?: string } }[] };
export type Receipt = { id: string; reference: string; receiptDate: string; createdAt: string; receivedBy: string; warehouseName: string; notes: string;
  lines: { position: number; accepted: string; damaged: string; rejected: string; orderLine: Pick<OrderLine, 'name' | 'sku' | 'unit' | 'stockTracked'> }[] };
export type StockItem = Option & { sku: string; unit: string };
export type Stock = { id: string; warehouse: Warehouse; item: StockItem; quantity: string; threshold: string | null; low: boolean };
export type MovementKind = 'RECEIPT' | 'TRANSFER' | 'ADJUSTMENT';
export const movementKinds: Record<MovementKind, string> = { RECEIPT: 'Goods receipt', TRANSFER: 'Stock transfer', ADJUSTMENT: 'Adjustment' };
export type Operation = { id: string; kind: MovementKind; reason: string; actorName: string; createdAt: string;
  movements: { delta: string; balanceAfter: string; balance: { warehouse: Option; item: StockItem } }[] };
