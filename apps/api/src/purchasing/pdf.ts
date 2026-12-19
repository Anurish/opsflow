import { dirname, join } from 'node:path';
import PDFDocument from 'pdfkit';
import type { PurchaseOrders } from './orders';

type Order = Awaited<ReturnType<PurchaseOrders['get']>>;
const fonts = join(dirname(require.resolve('geist/font/sans')), 'fonts', 'geist-sans');
const date = (value: Date) => new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeZone: 'UTC' }).format(value);
const clean = (value: string) => Array.from(value, character => character < ' ' || character === '\u007f' ? ' ' : character).join('');
const money = (value: { toFixed(places: number): string }) => value.toFixed(4).replace(/(\.\d{2})0+$/, '$1');

export function purchaseOrderPdf(order: Order): Promise<Buffer> {
  const document = new PDFDocument({ size: 'A4', margin: 44, bufferPages: true,
    info: { Title: 'Purchase order ' + order.number, Author: clean(order.issuerName) } });
  const output = new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = [];
    document.on('data', (chunk: Buffer) => chunks.push(chunk));
    document.once('end', () => resolve(Buffer.concat(chunks)));
    document.once('error', reject);
  });
  document.registerFont('Body', join(fonts, 'Geist-Regular.ttf')).registerFont('Heading', join(fonts, 'Geist-Bold.ttf'));
  const left = 44;
  const width = 507;
  const ink = '#18221e';
  const accent = '#176353';
  const muted = '#53635b';
  function title() {
    document.fillColor(accent).font('Heading').fontSize(10).text('OPSFLOW', left, 44);
    document.fillColor(ink).fontSize(24).text('Purchase order', left, 65);
    document.fontSize(12).text(order.number, 325, 65, { width: 226, align: 'right' });
    document.fillColor(muted).font('Body').fontSize(10).text(order.status.replaceAll('_', ' '), 325, 87, { width: 226, align: 'right' });
    document.moveTo(left, 105).lineTo(left + width, 105).strokeColor(accent).stroke();
  }
  function label(text: string, x: number, y: number) {
    document.fillColor(muted).font('Heading').fontSize(9).text(text, x, y, { lineBreak: false });
  }
  function body(value: string, x: number, y: number, span: number) {
    document.fillColor(ink).font('Body').fontSize(10).text(clean(value), x, y, { width: span });
    return document.y;
  }
  function columns(y: number) {
    document.rect(left, y, width, 25).fill('#e5f2ec');
    label('Item / SKU', left + 9, y + 7);
    label('Quantity', 285, y + 7);
    label('Unit price', 383, y + 7);
    label('Line total', 476, y + 7);
    return y + 29;
  }
  title();
  label('PURCHASING ORGANIZATION', left, 125);
  const issuerBottom = body(order.issuerName, left, 140, 230);
  label('SUPPLIER', 310, 125);
  const supplierBottom = body(order.supplierName, 310, 140, 240);
  const shippingY = Math.max(issuerBottom, supplierBottom) + 14;
  label('SHIP TO', left, shippingY);
  const shippingNameBottom = body(order.shipToName, left, shippingY + 15, 230);
  const addressBottom = body(order.shipToAddress, left, shippingNameBottom + 3, 230);
  label('DELIVERY & TERMS', 310, shippingY);
  const dateBottom = body('Required ' + date(order.deliveryDate) + '  |  ' + order.currency, 310, shippingY + 15, 240);
  const termsBottom = body((order.paymentTerms || 'Payment terms unspecified') +
    (order.issuedAt ? '  |  Issued ' + date(order.issuedAt) : ''), 310, dateBottom + 3, 240);
  let y = columns(Math.max(addressBottom, termsBottom) + 21);
  for (const line of order.lines) {
    document.font('Body').fontSize(10);
    const quantity = line.quantity.toString() + ' ' + line.unit;
    const height = Math.max(document.heightOfString(clean(line.name + ' / ' + line.sku), { width: 220 }),
      document.heightOfString(clean(quantity), { width: 88 })) + 14;
    if (y + height > 735) {
      document.addPage();
      title();
      y = columns(121);
    }
    body(line.name + ' / ' + line.sku, left + 9, y + 4, 220);
    body(quantity, 285, y + 4, 88);
    body(money(line.unitPrice), 383, y + 4, 90);
    body(money(line.total), 476, y + 4, 75);
    y += height;
    document.moveTo(left, y).lineTo(left + width, y).strokeColor('#dce4de').stroke();
  }
  if (y + 57 > 750) {
    document.addPage();
    title();
    y = 123;
  }
  label('ORDER TOTAL', 350, y + 18);
  document.fillColor(accent).font('Heading').fontSize(13).text(order.currency + ' ' + money(order.total), 412, y + 16, { width: 139, align: 'right' });
  const { start, count } = document.bufferedPageRange();
  for (let page = start; page < start + count; page++) {
    document.switchToPage(page);
    document.fillColor(muted).font('Body').fontSize(9).text(order.number + '   |   ' + (page + 1) + ' / ' + count, left, 778,
      { width, align: 'right', lineBreak: false });
  }
  document.end();
  return output;
}
