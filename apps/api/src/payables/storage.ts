import { randomUUID } from 'node:crypto';
import { BadRequestException, Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { Database } from '../infrastructure';
import { membership } from '../rbac';
import { audit, key } from '../procurement/records';
import { assertPayables } from './access';
import { editableInvoice } from './invoices';

type Tx = Prisma.TransactionClient;
export const maxInvoiceFile = 4 * 1024 * 1024;
export type Upload = { originalname: string; mimetype: string; buffer: Buffer };
export interface InvoiceObjectStore {
  put(tx: Tx, organizationId: string, key: string, bytes: Buffer): Promise<void>;
  get(tx: Tx, organizationId: string, key: string): Promise<Buffer>;
}

class DatabaseObjectStore implements InvoiceObjectStore {
  async put(tx: Tx, organizationId: string, key: string, bytes: Buffer) {
    await tx.privateObject.create({ data: { organizationId, key, bytes: new Uint8Array(bytes) }, select: { key: true } });
  }
  async get(tx: Tx, organizationId: string, key: string) {
    const record = await tx.privateObject.findUniqueOrThrow({ where: { organizationId_key: { organizationId, key } }, select: { bytes: true } });
    return Buffer.from(record.bytes);
  }
}

@Injectable()
export class Attachments {
  private readonly store: InvoiceObjectStore = new DatabaseObjectStore();
  constructor(private readonly db: Database) {}

  upload(organizationId: string, actorId: string, id: string, file?: Upload) {
    if (!file?.buffer || file.mimetype !== 'application/pdf' || file.buffer.length > maxInvoiceFile
      || !/^%PDF-\d\.\d/.test(file.buffer.subarray(0, 16).toString('ascii'))
      || !file.buffer.subarray(-2048).toString('ascii').trimEnd().endsWith('%%EOF')) {
      throw new BadRequestException('Choose a PDF invoice up to 4 MB.');
    }
    const requested = file.originalname.split(/[\\/]/).at(-1) ?? '';
    const name = (requested.replace(/\.pdf$/i, '').replace(/[^a-zA-Z0-9._ -]/g, '_').trim().slice(0, 100) || 'invoice') + '.pdf';
    const objectKey = organizationId + '/invoices/' + id + '/' + randomUUID() + '.pdf';
    return this.db.transaction(async tx => {
      assertPayables((await membership(tx, organizationId, actorId)).roles);
      const invoice = await tx.supplierInvoice.findUniqueOrThrow({ where: key(organizationId, id), select: { status: true } });
      if (!editableInvoice(invoice.status)) throw new BadRequestException('Add attachments while the invoice is draft or disputed.');
      const count = await tx.invoiceAttachment.count({ where: { organizationId, invoiceId: id } });
      if (count >= 5) throw new BadRequestException('An invoice can have up to five attachments.');
      await this.store.put(tx, organizationId, objectKey, file.buffer);
      const attachment = await tx.invoiceAttachment.create({ data: { organizationId, invoiceId: id, objectKey, name, size: file.buffer.length },
        select: { id: true, name: true, size: true, createdAt: true } });
      await audit(tx, organizationId, actorId, 'invoice', id, 'invoice_attachment_added', { attachmentId: attachment.id, size: attachment.size });
      return attachment;
    });
  }

  download(organizationId: string, actorId: string, invoiceId: string, id: string) {
    return this.db.transaction(async tx => {
      assertPayables((await membership(tx, organizationId, actorId)).roles);
      const attachment = await tx.invoiceAttachment.findUniqueOrThrow({ where: { ...key(organizationId, id), invoiceId },
        select: { objectKey: true, name: true } });
      return { name: attachment.name, bytes: await this.store.get(tx, organizationId, attachment.objectKey) };
    });
  }
}
