import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { SchoolProfile } from '../types/sipena.ts';

function escapeHtml(val: unknown): string {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function exportOfficialPdf(params: {
  school: SchoolProfile | null;
  title: string;
  metaLines?: string[];
  headers: string[];
  rows: Array<Array<string | number | boolean | null | undefined>>;
  filename: string;
  landscape?: boolean;
}) {
  const isLandscape = params.landscape ?? params.headers.length >= 8;
  const doc = new jsPDF({
    orientation: isLandscape ? 'landscape' : 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const schoolName = params.school?.name || 'SMP NEGERI 2 DARMARAJA';
  const kop1 = params.school?.kopLine1 || 'PEMERINTAH KABUPATEN SUMEDANG';
  const kop2 = params.school?.kopLine2 || 'DINAS PENDIDIKAN';
  const addr =
    params.school?.address ||
    'Jalan Pataruman, Desa Neglasari, Kecamatan Darmaraja, Kabupaten Sumedang, Provinsi Jawa Barat';
  const npsnPart = params.school?.npsn ? `NPSN: ${params.school.npsn}` : '';
  const contactPart = [npsnPart, params.school?.phone, params.school?.email]
    .filter(Boolean)
    .join(' · ');

  // Optional school logo in KOP
  if (params.school?.logoData && params.school.logoData.startsWith('data:image/')) {
    try {
      const fmt = params.school.logoData.includes('image/png') ? 'PNG' : 'JPEG';
      doc.addImage(params.school.logoData, fmt, 14, 10, 18, 18);
    } catch {
      // skip if format cannot be embedded
    }
  }

  doc.setTextColor(11, 31, 58);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text(kop1.toUpperCase(), pageWidth / 2, 13, { align: 'center' });
  doc.setFontSize(10);
  doc.text(kop2.toUpperCase(), pageWidth / 2, 18, { align: 'center' });
  doc.setFontSize(14);
  doc.text(schoolName.toUpperCase(), pageWidth / 2, 24, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);
  doc.text(addr, pageWidth / 2, 29, { align: 'center' });
  if (contactPart) {
    doc.text(contactPart, pageWidth / 2, 33, { align: 'center' });
  }

  // Double institutional divider line (navy + gold)
  const lineY = contactPart ? 36 : 32;
  doc.setDrawColor(11, 31, 58);
  doc.setLineWidth(0.8);
  doc.line(14, lineY, pageWidth - 14, lineY);
  doc.setDrawColor(201, 151, 26);
  doc.setLineWidth(0.35);
  doc.line(14, lineY + 1.2, pageWidth - 14, lineY + 1.2);

  // Report title
  doc.setTextColor(11, 31, 58);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11.5);
  doc.text(params.title.toUpperCase(), pageWidth / 2, lineY + 8, { align: 'center' });

  let cursorY = lineY + 13;
  if (params.metaLines && params.metaLines.length > 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(51, 65, 85);
    for (const ml of params.metaLines) {
      doc.text(ml, pageWidth / 2, cursorY, { align: 'center' });
      cursorY += 4.2;
    }
    cursorY += 2;
  }

  autoTable(doc, {
    startY: cursorY,
    head: [params.headers],
    body: params.rows.map((r) => r.map((c) => (c === null || c === undefined ? '-' : String(c)))),
    styles: {
      fontSize: params.headers.length >= 10 ? 7.2 : 8.2,
      cellPadding: 2,
      lineColor: [203, 213, 225],
      lineWidth: 0.15,
      textColor: [15, 23, 42],
    },
    headStyles: {
      fillColor: [11, 31, 58],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      halign: 'center',
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
    margin: { left: 14, right: 14 },
  });

  // Signature block
  const finalY =
    (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ||
    cursorY + 20;
  const pageHeight = doc.internal.pageSize.getHeight();
  let sigY = finalY + 12;
  if (sigY + 28 > pageHeight) {
    doc.addPage();
    sigY = 20;
  }

  const today = new Date().toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
  const sigX = pageWidth - 78;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(15, 23, 42);
  doc.text(`Darmaraja, ${today}`, sigX, sigY);
  doc.text('Mengetahui,', sigX, sigY + 5);
  doc.text('Kepala Sekolah', sigX, sigY + 9.5);
  doc.setFont('helvetica', 'bold');
  doc.text(params.school?.principalName || '(........................................)', sigX, sigY + 25);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  if (params.school?.principalNip) {
    doc.text(`NIP. ${params.school.principalNip}`, sigX, sigY + 29.5);
  }

  doc.save(params.filename.endsWith('.pdf') ? params.filename : `${params.filename}.pdf`);
}

export function exportOfficialWord(params: {
  school: SchoolProfile | null;
  title: string;
  metaLines?: string[];
  headers: string[];
  rows: Array<Array<string | number | boolean | null | undefined>>;
  filename: string;
}) {
  const schoolName = escapeHtml(params.school?.name || 'SMP NEGERI 2 DARMARAJA');
  const kop1 = escapeHtml(params.school?.kopLine1 || 'PEMERINTAH KABUPATEN SUMEDANG');
  const kop2 = escapeHtml(params.school?.kopLine2 || 'DINAS PENDIDIKAN');
  const addr = escapeHtml(
    params.school?.address ||
      'Jalan Pataruman, Desa Neglasari, Kecamatan Darmaraja, Kabupaten Sumedang, Provinsi Jawa Barat'
  );
  const contact = escapeHtml(
    [
      params.school?.npsn ? `NPSN: ${params.school.npsn}` : '',
      params.school?.phone || '',
      params.school?.email || '',
    ]
      .filter(Boolean)
      .join(' · ')
  );
  const today = escapeHtml(
    new Date().toLocaleDateString('id-ID', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    })
  );
  const principalName = escapeHtml(
    params.school?.principalName || '(........................................)'
  );
  const principalNip = params.school?.principalNip
    ? `<div>NIP. ${escapeHtml(params.school.principalNip)}</div>`
    : '';

  const logoImg =
    params.school?.logoData && params.school.logoData.startsWith('data:image/')
      ? `<img src="${params.school.logoData}" width="64" height="64" style="object-fit:contain;" />`
      : '';

  const html = `
<html xmlns:o="urn:schemas-microsoft-com:office:office"
      xmlns:w="urn:schemas-microsoft-com:office:word"
      xmlns="http://www.w3.org/TR/REC-html40">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(params.title)}</title>
  <style>
    body { font-family: Calibri, Arial, sans-serif; font-size: 10pt; color: #0f172a; }
    .kop { width: 100%; border-bottom: 3px solid #0b1f3a; padding-bottom: 8px; margin-bottom: 14px; }
    .kop td { border: none; vertical-align: middle; }
    .title { text-align: center; font-size: 12pt; font-weight: bold; color: #0b1f3a; margin: 12px 0 4px 0; }
    .meta { text-align: center; font-size: 9pt; color: #475569; margin-bottom: 12px; }
    table.data { width: 100%; border-collapse: collapse; margin-top: 8px; }
    table.data th { background: #0b1f3a; color: #ffffff; font-weight: bold; border: 1px solid #334155; padding: 6px; font-size: 9pt; }
    table.data td { border: 1px solid #cbd5e1; padding: 5px 6px; font-size: 9pt; }
    .sig { margin-top: 28px; width: 100%; }
    .sig td { border: none; }
  </style>
</head>
<body>
  <table class="kop">
    <tr>
      <td style="width:76px;text-align:center;">${logoImg}</td>
      <td style="text-align:center;">
        <div style="font-size:10pt;font-weight:bold;">${kop1}</div>
        <div style="font-size:10pt;font-weight:bold;">${kop2}</div>
        <div style="font-size:15pt;font-weight:bold;color:#0b1f3a;">${schoolName}</div>
        <div style="font-size:8.5pt;color:#475569;">${addr}</div>
        ${contact ? `<div style="font-size:8pt;color:#475569;">${contact}</div>` : ''}
      </td>
      <td style="width:76px;"></td>
    </tr>
  </table>
  <div class="title">${escapeHtml(params.title)}</div>
  ${
    params.metaLines?.length
      ? `<div class="meta">${params.metaLines.map((l) => escapeHtml(l)).join('<br/>')}</div>`
      : ''
  }
  <table class="data">
    <thead>
      <tr>${params.headers.map((h) => `<th>${escapeHtml(h)}</th>`).join('')}</tr>
    </thead>
    <tbody>
      ${params.rows
        .map(
          (r) =>
            `<tr>${r
              .map((c) => `<td>${escapeHtml(c === null || c === undefined ? '-' : c)}</td>`)
              .join('')}</tr>`
        )
        .join('')}
    </tbody>
  </table>
  <table class="sig">
    <tr>
      <td style="width:65%;"></td>
      <td style="width:35%;text-align:left;">
        <div>Darmaraja, ${today}</div>
        <div>Mengetahui,<br/>Kepala Sekolah</div>
        <div style="height:56px;"></div>
        <div style="font-weight:bold;text-decoration:underline;">${principalName}</div>
        ${principalNip}
      </td>
    </tr>
  </table>
</body>
</html>`;

  const blob = new Blob(['\ufeff', html], { type: 'application/msword;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = params.filename.endsWith('.doc') ? params.filename : `${params.filename}.doc`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
