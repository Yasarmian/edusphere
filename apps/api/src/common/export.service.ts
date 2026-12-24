import { Global, Injectable, Module, StreamableFile } from '@nestjs/common';
import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';
import { existsSync } from 'node:fs';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from './storage.service';

export interface ExportColumn {
  key: string;
  header: string;
  width?: number;
  align?: 'left' | 'right' | 'center';
}

export type ExportFormat = 'csv' | 'xlsx' | 'pdf';

export interface Branding {
  name: string;
  address?: string | null;
  phone?: string | null;
  email?: string | null;
  primary: string;
  accent: string;
  logo?: Buffer | null;
}

function csvCell(v: unknown): string {
  if (v == null) return '';
  let s = v instanceof Date ? v.toISOString().slice(0, 10) : String(v);
  // neutralise spreadsheet formula injection
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

@Injectable()
export class ExportService {
  constructor(private prisma: PrismaService, private storage: StorageService) {}

  async branding(institutionId: string): Promise<Branding> {
    const [inst, ws] = await Promise.all([
      this.prisma.institution.findUnique({ where: { id: institutionId } }),
      this.prisma.websiteSetting.findUnique({ where: { institutionId } }),
    ]);
    let logo: Buffer | null = null;
    const logoUrl = ws?.logoUrl ?? '';
    const m = logoUrl.match(/\/files\/(public\/.+\.(png|jpe?g))$/i);
    if (m) {
      try {
        logo = await this.storage.read(m[1]);
      } catch {
        logo = null;
      }
    }
    return {
      name: inst?.name ?? 'Institution',
      address: inst?.address,
      phone: inst?.phone,
      email: inst?.email,
      primary: ws?.primaryColor ?? '#0b2545',
      accent: ws?.accentColor ?? '#c9a227',
      logo,
    };
  }

  async export(format: ExportFormat, title: string, columns: ExportColumn[], rows: Array<Record<string, unknown>>, institutionId: string, filters?: string) {
    const safe = title.replace(/[^a-z0-9]+/gi, '-').toLowerCase();
    if (format === 'csv') {
      const lines = [columns.map((c) => csvCell(c.header)).join(','), ...rows.map((r) => columns.map((c) => csvCell(r[c.key])).join(','))];
      return new StreamableFile(Buffer.from('\uFEFF' + lines.join('\r\n'), 'utf8'), {
        type: 'text/csv; charset=utf-8',
        disposition: `attachment; filename="${safe}.csv"`,
      });
    }
    const brand = await this.branding(institutionId);
    if (format === 'xlsx') {
      const wb = new ExcelJS.Workbook();
      wb.creator = 'EduSphere';
      // Excel forbids * ? : \ / [ ] in sheet names and limits them to 31 characters
      const ws = wb.addWorksheet(title.replace(/[*?:\\/[\]]/g, '-').slice(0, 31));
      ws.addRow([brand.name]).font = { bold: true, size: 14 };
      ws.addRow([title]).font = { bold: true, size: 12 };
      if (filters) ws.addRow([filters]).font = { italic: true, size: 9 };
      ws.addRow([`Generated ${new Date().toLocaleString('en-PK', { timeZone: 'Asia/Karachi' })}`]).font = { size: 9 };
      ws.addRow([]);
      const header = ws.addRow(columns.map((c) => c.header));
      header.eachCell((cell) => {
        cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF' + brand.primary.replace('#', '') } };
      });
      for (const r of rows) ws.addRow(columns.map((c) => (r[c.key] instanceof Date ? (r[c.key] as Date).toISOString().slice(0, 10) : r[c.key] ?? '')));
      columns.forEach((c, i) => (ws.getColumn(i + 1).width = c.width ?? Math.max(12, c.header.length + 4)));
      const buf = Buffer.from(await wb.xlsx.writeBuffer());
      return new StreamableFile(buf, {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        disposition: `attachment; filename="${safe}.xlsx"`,
      });
    }
    const pdf = await this.tablePdf(brand, title, columns, rows, filters);
    return new StreamableFile(pdf, { type: 'application/pdf', disposition: `inline; filename="${safe}.pdf"` });
  }

  /** Branded tabular PDF report with pagination and repeated headers. */
  async tablePdf(brand: Branding, title: string, columns: ExportColumn[], rows: Array<Record<string, unknown>>, filters?: string): Promise<Buffer> {
    const landscape = columns.length > 6;
    const doc = new PDFDocument({ size: 'A4', layout: landscape ? 'landscape' : 'portrait', margin: 36, bufferPages: true });
    const chunks: Buffer[] = [];
    doc.on('data', (c) => chunks.push(c));
    const done = new Promise<Buffer>((res) => doc.on('end', () => res(Buffer.concat(chunks))));
    const width = doc.page.width - 72;
    const totalWeight = columns.reduce((a, c) => a + (c.width ?? 12), 0);
    const colW = columns.map((c) => ((c.width ?? 12) / totalWeight) * width);

    const header = () => {
      this.letterhead(doc, brand);
      doc.fontSize(12).fillColor('#111').font('Helvetica-Bold').text(title, 36, doc.y + 4);
      if (filters) doc.fontSize(8).font('Helvetica').fillColor('#555').text(filters);
      doc.moveDown(0.5);
      const y = doc.y;
      doc.rect(36, y, width, 18).fill(brand.primary);
      let x = 36;
      doc.fillColor('#fff').font('Helvetica-Bold').fontSize(8);
      columns.forEach((c, i) => {
        doc.text(c.header, x + 3, y + 5, { width: colW[i] - 6, align: c.align ?? 'left', lineBreak: false, ellipsis: true });
        x += colW[i];
      });
      doc.y = y + 20;
    };
    header();
    doc.font('Helvetica').fontSize(8).fillColor('#111');
    rows.forEach((r, idx) => {
      if (doc.y > doc.page.height - 60) {
        doc.addPage();
        header();
        doc.font('Helvetica').fontSize(8).fillColor('#111');
      }
      const y = doc.y;
      if (idx % 2 === 1) doc.rect(36, y - 2, width, 14).fill('#f3f5f9').fillColor('#111');
      let x = 36;
      columns.forEach((c, i) => {
        const v = r[c.key];
        const s = v == null ? '' : v instanceof Date ? v.toISOString().slice(0, 10) : String(v);
        doc.text(s, x + 3, y, { width: colW[i] - 6, align: c.align ?? 'left', lineBreak: false, ellipsis: true });
        x += colW[i];
      });
      doc.y = y + 14;
    });
    if (!rows.length) doc.text('No records found for the selected filters.', 36, doc.y + 6);
    const range = doc.bufferedPageRange();
    for (let i = 0; i < range.count; i++) {
      doc.switchToPage(i);
      doc.fontSize(7).fillColor('#777').text(
        `${brand.name} · Generated ${new Date().toLocaleString('en-PK', { timeZone: 'Asia/Karachi' })} · Page ${i + 1} of ${range.count}`,
        36, doc.page.height - 28, { width, align: 'center', lineBreak: false },
      );
    }
    doc.end();
    return done;
  }

  letterhead(doc: PDFKit.PDFDocument, brand: Branding, top = 30) {
    const width = doc.page.width - 72;
    let textX = 36;
    if (brand.logo) {
      try {
        doc.image(brand.logo, 36, top, { fit: [44, 44] });
        textX = 88;
      } catch {
        /* ignore invalid logo */
      }
    }
    doc.fillColor(brand.primary).font('Helvetica-Bold').fontSize(15).text(brand.name, textX, top + 2, { width: width - (textX - 36) });
    doc.font('Helvetica').fontSize(8).fillColor('#444')
      .text([brand.address, brand.phone, brand.email].filter(Boolean).join('  |  '), textX, doc.y + 1, { width: width - (textX - 36) });
    const y = Math.max(doc.y, top + 46) + 4;
    doc.moveTo(36, y).lineTo(36 + width, y).lineWidth(2).strokeColor(brand.accent).stroke();
    doc.y = y + 8;
  }

  async qr(text: string): Promise<Buffer> {
    return QRCode.toBuffer(text, { margin: 1, width: 180, errorCorrectionLevel: 'M' });
  }

  pdfToBuffer(build: (doc: PDFKit.PDFDocument) => Promise<void> | void, opts: PDFKit.PDFDocumentOptions = { size: 'A4', margin: 36 }): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      const doc = new PDFDocument(opts);
      const chunks: Buffer[] = [];
      doc.on('data', (c) => chunks.push(c));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);
      Promise.resolve(build(doc)).then(() => doc.end()).catch(reject);
    });
  }

  pdfFile(buf: Buffer, name: string) {
    return new StreamableFile(buf, { type: 'application/pdf', disposition: `inline; filename="${name}.pdf"` });
  }

  /** Loads a student/employee photo for PDFs (public or private storage). */
  async photo(fileId: string | null | undefined): Promise<Buffer | null> {
    if (!fileId) return null;
    const f = await this.prisma.mediaFile.findUnique({ where: { id: fileId } });
    if (!f || !/image\/(png|jpeg)/.test(f.mimeType)) return null;
    try {
      return await this.storage.read(f.storageKey);
    } catch {
      return null;
    }
  }

  fontExists(path: string) {
    return existsSync(path);
  }
}

@Global()
@Module({ providers: [ExportService], exports: [ExportService] })
export class ExportModule {}
