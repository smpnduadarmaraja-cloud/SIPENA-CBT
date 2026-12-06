import ExcelJS from 'exceljs';
import { sanitizeCsvCell } from './security.ts';

export async function createExcelBuffer(params: {
  sheetName: string;
  title?: string;
  subtitle?: string;
  headers: string[];
  rows: Array<Array<string | number | boolean | null | undefined>>;
  columnWidths?: number[];
  notes?: string[];
}): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'SIPENA CBT - SMP Negeri 2 Darmaraja';
  wb.created = new Date();

  const ws = wb.addWorksheet(params.sheetName.slice(0, 31));
  let startRow = 1;

  if (params.title) {
    ws.mergeCells(startRow, 1, startRow, Math.max(1, params.headers.length));
    const cell = ws.getCell(startRow, 1);
    cell.value = params.title;
    cell.font = { name: 'Calibri', size: 13, bold: true, color: { argb: 'FF0B1F3A' } };
    cell.alignment = { horizontal: 'center', vertical: 'middle' };
    ws.getRow(startRow).height = 24;
    startRow++;
  }

  if (params.subtitle) {
    ws.mergeCells(startRow, 1, startRow, Math.max(1, params.headers.length));
    const cell = ws.getCell(startRow, 1);
    cell.value = params.subtitle;
    cell.font = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FF475569' } };
    cell.alignment = { horizontal: 'center', vertical: 'middle' };
    ws.getRow(startRow).height = 18;
    startRow++;
    startRow++; // blank spacer row
  }

  const headerRow = ws.getRow(startRow);
  headerRow.values = params.headers;
  headerRow.height = 24;
  headerRow.eachCell((cell) => {
    cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF0B1F3A' },
    };
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      bottom: { style: 'medium', color: { argb: 'FFC9971A' } },
      left: { style: 'thin', color: { argb: 'FF334155' } },
      right: { style: 'thin', color: { argb: 'FF334155' } },
    };
  });

  params.rows.forEach((r, idx) => {
    const row = ws.addRow(
      r.map((val) => {
        if (typeof val === 'number') return val;
        if (typeof val === 'boolean') return val ? 'Ya' : 'Tidak';
        return sanitizeCsvCell(val ?? '');
      })
    );
    row.eachCell((cell) => {
      cell.font = { name: 'Calibri', size: 10, color: { argb: 'FF0F172A' } };
      if (idx % 2 === 1) {
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: 'FFF8FAFC' },
        };
      }
      cell.alignment = { vertical: 'middle', wrapText: true };
      cell.border = {
        top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
      };
    });
  });

  if (params.notes && params.notes.length > 0) {
    ws.addRow([]);
    for (const note of params.notes) {
      const r = ws.addRow([note]);
      r.getCell(1).font = { name: 'Calibri', size: 9, italic: true, color: { argb: 'FF64748B' } };
    }
  }

  params.headers.forEach((h, i) => {
    const col = ws.getColumn(i + 1);
    if (params.columnWidths?.[i]) {
      col.width = params.columnWidths[i];
    } else {
      col.width = Math.max(14, Math.min(40, h.length + 6));
    }
  });

  const arrayBuffer = await wb.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}

export async function parseExcelBase64(
  fileBase64: string,
  maxRows = 2000
): Promise<{ headers: string[]; rows: Record<string, string>[] }> {
  const clean = fileBase64.includes(',') ? fileBase64.split(',')[1] : fileBase64;
  const buf = Buffer.from(clean, 'base64');
  if (buf.length === 0) {
    throw new Error('Berkas Excel kosong.');
  }
  if (buf.length > 5 * 1024 * 1024) {
    throw new Error('Ukuran berkas Excel maksimal 5 MB.');
  }

  const wb = new ExcelJS.Workbook();
  // @ts-expect-error exceljs Buffer type variance across Node 22 @types/node
  await wb.xlsx.load(buf);
  const ws = wb.worksheets[0];
  if (!ws) {
    throw new Error('Sheet Excel tidak ditemukan.');
  }

  // Find first non-empty header row
  let headerRowIdx = 0;
  let headers: string[] = [];
  ws.eachRow((row, rowNumber) => {
    if (headerRowIdx !== 0) return;
    const vals: string[] = [];
    for (let c = 1; c <= row.cellCount; c++) {
      const v = row.getCell(c).text?.trim() || '';
      vals.push(v);
    }
    const nonEmpty = vals.filter((x) => x.length > 0);
    if (nonEmpty.length >= 2) {
      headerRowIdx = rowNumber;
      headers = vals.map((h) => h.toLowerCase().replace(/\s+/g, '_').replace(/[^a-z0-9_]/g, ''));
    }
  });

  if (headerRowIdx === 0 || headers.length === 0) {
    throw new Error('Header kolom tidak ditemukan pada berkas Excel.');
  }

  const rows: Record<string, string>[] = [];
  ws.eachRow((row, rowNumber) => {
    if (rowNumber <= headerRowIdx) return;
    if (rows.length >= maxRows) return;
    const obj: Record<string, string> = {};
    let hasValue = false;
    headers.forEach((key, idx) => {
      if (!key) return;
      const cell = row.getCell(idx + 1);
      const val = (cell.text ?? String(cell.value ?? '')).trim();
      obj[key] = val;
      if (val.length > 0) hasValue = true;
    });
    if (hasValue) rows.push(obj);
  });

  return { headers, rows };
}
