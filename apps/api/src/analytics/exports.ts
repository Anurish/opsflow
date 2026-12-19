import { dirname, join } from 'node:path';
import PDFDocument from 'pdfkit';
import type { Column, Row } from './reports';

type Report = { title: string; columns: Column[]; items: Row[] };
function csvValue(value: string, numeric: boolean) {
  const formula = /^[\s\uFEFF]*[=+@\-\t\r\n]/.test(value);
  const safe = formula && (!numeric || !/^-?\d+(\.\d+)?$/.test(value)) ? "'" + value : value;
  return '"' + safe.replace(/"/g, '""') + '"';
}
export function reportCsv(report: Report) {
  const columns = report.columns;
  return Buffer.from([columns.map(column => csvValue(column.label, false)).join(','),
    ...report.items.map(item => columns.map(column => csvValue(String(item[column.key] ?? ''), column.type === 'number' || column.type === 'decimal')).join(','))
  ].join('\r\n') + '\r\n', 'utf8');
}

const fontPath = join(dirname(require.resolve('geist/font/sans')), 'fonts', 'geist-sans');
const safe = (value: string) => Array.from(value, char => char < ' ' || char === '\u007f' ? ' ' : char).join('');

export function reportPdf(report: Report, period: { from?: string; to?: string }) {
  const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 42, bufferPages: true, info: { Title: report.title } });
  const complete = new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.once('end', () => resolve(Buffer.concat(chunks)));
    doc.once('error', reject);
  });
  doc.registerFont('regular', join(fontPath, 'Geist-Regular.ttf')).registerFont('bold', join(fontPath, 'Geist-Bold.ttf'));
  const margin = 42;
  const width = 757;
  const widths = report.columns.map((column, index) => width * ((index === 0 && !column.type ? 1.6 : 1) /
    (report.columns.length + (report.columns[0].type ? 0 : 0.6))));
  const range = period.from || period.to ? (period.from ?? 'All earlier dates') + ' to ' + (period.to ?? 'Latest records') : 'Default reporting scope';

  function header() {
    doc.fillColor('#176353').font('bold').fontSize(10).text('OPSFLOW REPORTING', margin, 38);
    doc.fillColor('#18221e').fontSize(24).text(report.title, margin, 55);
    doc.fillColor('#53635b').font('regular').fontSize(10).text(range + '   |   ' + report.items.length + ' records', margin, 88);
    doc.rect(margin, 112, width, 27).fill('#e5f2ec');
    doc.font('bold').fillColor('#18221e').fontSize(9);
    let x = margin;
    for (const [index, column] of report.columns.entries()) {
      doc.text(column.label, x + 5, 119, { width: widths[index] - 10 });
      x += widths[index];
    }
    return 140;
  }
  let y = header();
  if (!report.items.length) doc.font('regular').fillColor('#53635b').text('No records match the reporting scope.', margin, y + 17);
  for (const [index, row] of report.items.entries()) {
    const values = report.columns.map(column => safe(String(row[column.key] ?? '')));
    doc.font('regular').fontSize(9);
    const height = Math.max(14, ...values.map((value, column) => doc.heightOfString(value, { width: widths[column] - 10 }))) + 10;
    if (y + height > doc.page.height - 64) { doc.addPage(); y = header(); }
    if (index % 2 === 0) doc.rect(margin, y, width, height).fill('#f1f4f1');
    doc.fillColor('#18221e').font('regular').fontSize(9);
    let x = margin;
    for (const [col, value] of values.entries()) {
      doc.text(value, x + 5, y + 5, { width: widths[col] - 10 });
      x += widths[col];
    }
    y += height;
  }
  const { start, count } = doc.bufferedPageRange();
  for (let page = start; page < start + count; page++) {
    doc.switchToPage(page);
    doc.fillColor('#53635b').font('regular').fontSize(9).text('Page ' + (page + 1) + ' of ' + count, margin, doc.page.height - 54,
      { width, align: 'right', lineBreak: false });
  }
  doc.end();
  return complete;
}
