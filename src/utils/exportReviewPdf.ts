import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  formatHoursLabel,
  formatYmdIndonesian,
  type EmployeeReviewSummary,
} from './attendanceReview';
import { formatIndonesiaDateFull, formatIndonesiaTimeShort } from './indonesiaTime';

const INK = [17, 17, 19] as const;
const ACCENT = [211, 84, 0] as const;
const SLATE = [71, 85, 105] as const;
const PAPER = [248, 247, 244] as const;
const GREEN_TEXT = [21, 128, 61] as const;
const GREEN_BG = [236, 253, 245] as const;
const BLUE_TEXT = [29, 78, 216] as const;
const BLUE_BG = [239, 246, 255] as const;
const AMBER_TEXT = [180, 83, 9] as const;
const AMBER_BG = [255, 247, 237] as const;
const RED_TEXT = [185, 28, 28] as const;
const RED_BG = [254, 242, 242] as const;

function drawGovHeader(
  doc: jsPDF,
  title: string,
  subtitle: string,
  periodLabel: string
) {
  const pageWidth = doc.internal.pageSize.getWidth();

  // Top dark government banner
  doc.setFillColor(...INK);
  doc.rect(0, 0, pageWidth, 26, 'F');
  doc.setFillColor(...ACCENT);
  doc.rect(0, 26, pageWidth, 1.8, 'F');

  // Official emblem badge
  doc.setDrawColor(...ACCENT);
  doc.setLineWidth(0.7);
  doc.circle(19, 13, 6.2, 'S');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text('SA', 19, 14.3, { align: 'center' });

  doc.setFontSize(7.5);
  doc.setTextColor(251, 146, 60);
  doc.text('PEMERINTAH SAN ANDREAS · DIVISI SDM & PENGAWASAN', 29, 9.5);

  doc.setFontSize(13.5);
  doc.setTextColor(255, 255, 255);
  doc.text(title, 29, 16.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(215, 220, 228);
  doc.text(subtitle, 29, 22);

  // Right period meta box
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.2);
  doc.setTextColor(251, 146, 60);
  doc.text('PERIODE REVIEW', pageWidth - 14, 10, { align: 'right' });
  doc.setFontSize(9);
  doc.setTextColor(255, 255, 255);
  doc.text(periodLabel, pageWidth - 14, 16, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7);
  doc.setTextColor(200, 206, 214);
  const nowIso = new Date().toISOString();
  doc.text(
    `Dicetak: ${formatIndonesiaDateFull(Date.now())} ${formatIndonesiaTimeShort(nowIso)}`,
    pageWidth - 14,
    21.8,
    { align: 'right' }
  );
}

function drawKpiBoxes(
  doc: jsPDF,
  y: number,
  cards: { label: string; value: string; sub?: string; color?: readonly [number, number, number] }[]
): number {
  const pageWidth = doc.internal.pageSize.getWidth();
  const marginX = 14;
  const gap = 3.5;
  const available = pageWidth - marginX * 2 - gap * (cards.length - 1);
  const boxW = available / cards.length;
  const boxH = 19;

  cards.forEach((card, idx) => {
    const x = marginX + idx * (boxW + gap);
    doc.setFillColor(...PAPER);
    doc.setDrawColor(209, 213, 219);
    doc.setLineWidth(0.35);
    doc.rect(x, y, boxW, boxH, 'FD');

    const accent = card.color ?? INK;
    doc.setFillColor(...accent);
    doc.rect(x, y, boxW, 1.4, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.6);
    doc.setTextColor(...SLATE);
    doc.text(card.label.toUpperCase(), x + 3, y + 6.2);

    doc.setFontSize(13.5);
    doc.setTextColor(...accent);
    doc.text(card.value, x + 3, y + 13.4);

    if (card.sub) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.2);
      doc.setTextColor(...SLATE);
      doc.text(card.sub, x + 3, y + 17.2);
    }
  });

  return y + boxH + 6;
}

function drawFooters(doc: jsPDF, signerLabel: string) {
  const pageCount = doc.getNumberOfPages();
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();

  for (let i = 1; i <= pageCount; i += 1) {
    doc.setPage(i);
    doc.setDrawColor(209, 213, 219);
    doc.setLineWidth(0.3);
    doc.line(14, pageHeight - 12, pageWidth - 14, pageHeight - 12);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(...SLATE);
    doc.text(
      `Pemerintah San Andreas · Dokumen Resmi Rekap Kehadiran (${signerLabel})`,
      14,
      pageHeight - 7.2
    );
    doc.text(`Halaman ${i} dari ${pageCount}`, pageWidth - 14, pageHeight - 7.2, {
      align: 'right',
    });
  }
}

function getLastAutoTableY(doc: jsPDF, fallback: number): number {
  const anyDoc = doc as unknown as { lastAutoTable?: { finalY?: number } };
  return typeof anyDoc.lastAutoTable?.finalY === 'number'
    ? anyDoc.lastAutoTable.finalY
    : fallback;
}

function drawSignatureBlock(doc: jsPDF, startY: number, signerName: string) {
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  let y = startY;
  if (y + 32 > pageHeight - 16) {
    doc.addPage();
    y = 22;
  }

  const boxX = pageWidth - 78;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(...SLATE);
  doc.text(`San Andreas, ${formatIndonesiaDateFull(Date.now())}`, boxX, y);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(...INK);
  doc.text('Disahkan oleh HR / Pimpinan,', boxX, y + 4.8);

  doc.setDrawColor(...INK);
  doc.setLineWidth(0.4);
  doc.line(boxX, y + 20, pageWidth - 14, y + 20);
  doc.setFontSize(8.5);
  doc.text(signerName || 'HR Pemerintah San Andreas', boxX, y + 24.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7);
  doc.setTextColor(...SLATE);
  doc.text('Portal SDM Pemerintah San Andreas', boxX, y + 28.5);
}

function renderEmployeeDailySection(
  doc: jsPDF,
  summary: EmployeeReviewSummary,
  startY: number
): number {
  const pageWidth = doc.internal.pageSize.getWidth();
  let y = startY;

  // Identity card
  doc.setFillColor(...PAPER);
  doc.setDrawColor(...INK);
  doc.setLineWidth(0.45);
  doc.rect(14, y, pageWidth - 28, 17, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(...INK);
  doc.text(summary.employee.fullName, 18, y + 6.8);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(...SLATE);
  doc.text(
    `NIP: ${summary.employee.nip}  ·  ${summary.rankTitle}  ·  ${summary.departmentName}`,
    18,
    y + 12.2
  );

  // Discipline pill
  const badgeColor: {
    bg: readonly [number, number, number];
    text: readonly [number, number, number];
  } =
    summary.absentNoNoticeDays >= 3
      ? { bg: RED_BG, text: RED_TEXT }
      : summary.absentNoNoticeDays >= 1
      ? { bg: AMBER_BG, text: AMBER_TEXT }
      : { bg: GREEN_BG, text: GREEN_TEXT };
  doc.setFillColor(badgeColor.bg[0], badgeColor.bg[1], badgeColor.bg[2]);
  doc.setDrawColor(badgeColor.text[0], badgeColor.text[1], badgeColor.text[2]);
  doc.setLineWidth(0.3);
  doc.rect(pageWidth - 52, y + 4.5, 34, 8, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.2);
  doc.setTextColor(badgeColor.text[0], badgeColor.text[1], badgeColor.text[2]);
  doc.text(summary.disciplineLabel.toUpperCase(), pageWidth - 35, y + 9.7, {
    align: 'center',
  });

  y = drawKpiBoxes(doc, y + 21, [
    {
      label: 'Total Masuk',
      value: `${summary.presentDays} Hari`,
      sub: `dari ${summary.evaluatedDaysCount} hari dievaluasi`,
      color: GREEN_TEXT,
    },
    {
      label: 'Total Jam Duty',
      value: `${summary.dutyHours.toFixed(2)} Jam`,
      sub: `${formatHoursLabel(summary.dutyHours)} (${summary.dutySessionsCount} sesi)`,
      color: INK,
    },
    {
      label: 'Surat Izin',
      value: `${summary.izinDaysApproved} Hari`,
      sub:
        summary.izinDaysPending > 0
          ? `+${summary.izinDaysPending} hr menunggu HR`
          : `${summary.izinRequestsCount} pengajuan`,
      color: BLUE_TEXT,
    },
    {
      label: 'Dinas Luar',
      value: `${summary.dinasLuarCount} Kali`,
      sub: `${summary.dinasLuarDays} hari kegiatan`,
      color: AMBER_TEXT,
    },
    {
      label: 'Tidak Masuk & Tdk Izin',
      value: `${summary.absentNoNoticeDays} Hari`,
      sub: summary.absentNoNoticeDays === 0 ? 'Nihil / Disiplin' : 'Tanpa keterangan',
      color: summary.absentNoNoticeDays > 0 ? RED_TEXT : GREEN_TEXT,
    },
  ]);

  autoTable(doc, {
    startY: y,
    margin: { left: 14, right: 14, bottom: 18 },
    head: [['Tanggal', 'Hari', 'Status', 'Jam Duty', 'Keterangan / Alasan / Tujuan']],
    body: summary.dailyEntries.map((row) => [
      formatYmdIndonesian(row.dateYmd),
      row.dayName,
      row.status === 'masuk'
        ? 'MASUK'
        : row.status === 'masuk_izin'
        ? 'MASUK/IZIN'
        : row.status === 'izin'
        ? 'IZIN'
        : row.status === 'dinas_luar'
        ? 'DINAS LUAR'
        : row.status === 'alpa'
        ? 'TANPA KET.'
        : 'MENDATANG',
      row.dutyHours > 0 ? `${row.dutyHours.toFixed(2)} Jam` : '-',
      row.note || '-',
    ]),
    styles: {
      font: 'helvetica',
      fontSize: 7.8,
      cellPadding: 2.6,
      textColor: [...INK],
      lineColor: [226, 232, 240],
      lineWidth: 0.25,
    },
    headStyles: {
      fillColor: [...INK],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 7.6,
    },
    alternateRowStyles: {
      fillColor: [250, 250, 248],
    },
    columnStyles: {
      0: { cellWidth: 32 },
      1: { cellWidth: 20 },
      2: { cellWidth: 27, halign: 'center', fontStyle: 'bold' },
      3: { cellWidth: 23, halign: 'right' },
      4: { cellWidth: 'auto' },
    },
    didParseCell: (data) => {
      if (data.section === 'body' && data.column.index === 2) {
        const val = String(data.cell.raw || '');
        if (val === 'MASUK' || val === 'MASUK/IZIN') {
          data.cell.styles.fillColor = [...GREEN_BG];
          data.cell.styles.textColor = [...GREEN_TEXT];
        } else if (val === 'IZIN') {
          data.cell.styles.fillColor = [...BLUE_BG];
          data.cell.styles.textColor = [...BLUE_TEXT];
        } else if (val === 'DINAS LUAR') {
          data.cell.styles.fillColor = [...AMBER_BG];
          data.cell.styles.textColor = [...AMBER_TEXT];
        } else if (val === 'TANPA KET.') {
          data.cell.styles.fillColor = [...RED_BG];
          data.cell.styles.textColor = [...RED_TEXT];
        }
      }
    },
  });

  return getLastAutoTableY(doc, y + 30) + 8;
}

export function downloadSingleEmployeeReviewPdf(params: {
  summary: EmployeeReviewSummary;
  periodStart: string;
  periodEnd: string;
  signerName: string;
}) {
  const { summary, periodStart, periodEnd, signerName } = params;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const periodLabel = `${formatYmdIndonesian(periodStart)} – ${formatYmdIndonesian(periodEnd)}`;

  drawGovHeader(
    doc,
    'REVIEW KEHADIRAN, DUTY & IZIN PEGAWAI',
    'Laporan Individual Rekap Absensi, Jam Duty, Surat Izin & Dinas Luar',
    periodLabel
  );

  const afterY = renderEmployeeDailySection(doc, summary, 34);
  drawSignatureBlock(doc, afterY + 2, signerName);
  drawFooters(doc, signerName);

  const safeName = summary.employee.fullName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
  doc.save(`Review_${safeName || 'pegawai'}_${periodStart}_${periodEnd}.pdf`);
}

export function downloadTeamReviewPdf(params: {
  summaries: EmployeeReviewSummary[];
  totals: {
    employees: number;
    presentDays: number;
    dutyHours: number;
    izinDaysApproved: number;
    izinDaysPending: number;
    dinasLuarCount: number;
    absentNoNoticeDays: number;
  };
  periodStart: string;
  periodEnd: string;
  evaluatedDays: number;
  includeDailyDetails: boolean;
  signerName: string;
}) {
  const {
    summaries,
    totals,
    periodStart,
    periodEnd,
    evaluatedDays,
    includeDailyDetails,
    signerName,
  } = params;

  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const periodLabel = `${formatYmdIndonesian(periodStart)} – ${formatYmdIndonesian(periodEnd)}`;

  drawGovHeader(
    doc,
    'REKAPITULASI KEHADIRAN, DUTY & IZIN PEGAWAI',
    'Laporan Resmi Gabungan Absensi, Jam Duty, Surat Izin, Dinas Luar & Ketidakhadiran Tanpa Izin',
    periodLabel
  );

  const nextY = drawKpiBoxes(doc, 33, [
    {
      label: 'Total Pegawai',
      value: `${totals.employees} Org`,
      sub: `${evaluatedDays} hari dievaluasi`,
      color: INK,
    },
    {
      label: 'Total Hari Masuk',
      value: `${totals.presentDays} Hr`,
      sub: 'akumulasi seluruh pegawai',
      color: GREEN_TEXT,
    },
    {
      label: 'Total Jam Duty',
      value: `${totals.dutyHours.toFixed(2)} Jam`,
      sub: formatHoursLabel(totals.dutyHours),
      color: ACCENT,
    },
    {
      label: 'Total Hari Izin',
      value: `${totals.izinDaysApproved} Hr`,
      sub:
        totals.izinDaysPending > 0
          ? `+${totals.izinDaysPending} hr pending`
          : 'surat izin disetujui',
      color: BLUE_TEXT,
    },
    {
      label: 'Dinas Luar',
      value: `${totals.dinasLuarCount} Kali`,
      sub: 'tercatat #form-dinas-luar',
      color: AMBER_TEXT,
    },
    {
      label: 'Tanpa Keterangan',
      value: `${totals.absentNoNoticeDays} Hr`,
      sub: 'tidak masuk & tidak izin',
      color: totals.absentNoNoticeDays > 0 ? RED_TEXT : GREEN_TEXT,
    },
  ]);

  autoTable(doc, {
    startY: nextY,
    margin: { left: 14, right: 14, bottom: 18 },
    head: [
      [
        'No',
        'NIP',
        'Nama Pegawai',
        'Jabatan',
        'Divisi',
        'Masuk (Hr)',
        'Jam Duty',
        'Izin (Hr)',
        'Dinas Luar',
        'Tanpa Ket.',
        'Evaluasi',
      ],
    ],
    body: summaries.map((s, idx) => [
      String(idx + 1),
      s.employee.nip,
      s.employee.fullName,
      s.rankTitle,
      s.departmentName,
      `${s.presentDays}`,
      `${s.dutyHours.toFixed(2)} j`,
      s.izinDaysPending > 0
        ? `${s.izinDaysApproved} (+${s.izinDaysPending})`
        : `${s.izinDaysApproved}`,
      `${s.dinasLuarCount}x`,
      `${s.absentNoNoticeDays} hr`,
      s.disciplineLabel,
    ]),
    foot: [
      [
        '',
        '',
        'TOTAL KESELURUHAN',
        '',
        `${totals.employees} Pegawai`,
        `${totals.presentDays}`,
        `${totals.dutyHours.toFixed(2)} j`,
        `${totals.izinDaysApproved}`,
        `${totals.dinasLuarCount}x`,
        `${totals.absentNoNoticeDays} hr`,
        '',
      ],
    ],
    styles: {
      font: 'helvetica',
      fontSize: 7.5,
      cellPadding: 2.5,
      textColor: [...INK],
      lineColor: [226, 232, 240],
      lineWidth: 0.25,
    },
    headStyles: {
      fillColor: [...INK],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 7.2,
      halign: 'center',
    },
    footStyles: {
      fillColor: [...PAPER],
      textColor: [...INK],
      fontStyle: 'bold',
      fontSize: 7.4,
      lineColor: [...INK],
      lineWidth: 0.35,
    },
    alternateRowStyles: {
      fillColor: [250, 250, 248],
    },
    columnStyles: {
      0: { cellWidth: 9, halign: 'center' },
      1: { cellWidth: 24 },
      2: { cellWidth: 38, fontStyle: 'bold' },
      3: { cellWidth: 34 },
      4: { cellWidth: 38 },
      5: { cellWidth: 18, halign: 'center' },
      6: { cellWidth: 20, halign: 'right', fontStyle: 'bold' },
      7: { cellWidth: 19, halign: 'center' },
      8: { cellWidth: 19, halign: 'center' },
      9: { cellWidth: 19, halign: 'center', fontStyle: 'bold' },
      10: { cellWidth: 'auto', halign: 'center' },
    },
    didParseCell: (data) => {
      if (data.section === 'body') {
        if (data.column.index === 5 && Number(data.cell.raw) > 0) {
          data.cell.styles.textColor = [...GREEN_TEXT];
        }
        if (data.column.index === 7 && String(data.cell.raw) !== '0') {
          data.cell.styles.textColor = [...BLUE_TEXT];
        }
        if (data.column.index === 9) {
          const n = parseInt(String(data.cell.raw || '0'), 10);
          if (n > 0) {
            data.cell.styles.fillColor = [...RED_BG];
            data.cell.styles.textColor = [...RED_TEXT];
          } else {
            data.cell.styles.textColor = [...GREEN_TEXT];
          }
        }
        if (data.column.index === 10) {
          const label = String(data.cell.raw || '');
          if (label === 'Sangat Baik') {
            data.cell.styles.textColor = [...GREEN_TEXT];
            data.cell.styles.fontStyle = 'bold';
          } else if (label === 'Perlu Pembinaan') {
            data.cell.styles.fillColor = [...RED_BG];
            data.cell.styles.textColor = [...RED_TEXT];
            data.cell.styles.fontStyle = 'bold';
          } else if (label === 'Perlu Evaluasi') {
            data.cell.styles.textColor = [...AMBER_TEXT];
            data.cell.styles.fontStyle = 'bold';
          }
        }
      }
    },
  });

  const endSummaryY = getLastAutoTableY(doc, nextY + 40) + 8;
  drawSignatureBlock(doc, endSummaryY, signerName);

  // Optional per-employee daily breakdown pages
  if (includeDailyDetails) {
    for (const s of summaries) {
      doc.addPage('a4', 'portrait');
      drawGovHeader(
        doc,
        'LAMPIRAN DETAIL HARIAN PEGAWAI',
        `${s.employee.fullName} (${s.employee.nip}) · ${s.rankTitle}`,
        periodLabel
      );
      renderEmployeeDailySection(doc, s, 34);
    }
  }

  drawFooters(doc, signerName);
  doc.save(`Rekap_Kehadiran_Izin_${periodStart}_${periodEnd}.pdf`);
}

export function downloadReviewCsv(params: {
  summaries: EmployeeReviewSummary[];
  periodStart: string;
  periodEnd: string;
}) {
  const { summaries, periodStart, periodEnd } = params;
  const esc = (v: string | number) => {
    const s = String(v ?? '');
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };

  const headers = [
    'NIP',
    'Nama Pegawai',
    'Jabatan',
    'Divisi',
    'Periode Mulai',
    'Periode Selesai',
    'Hari Dievaluasi',
    'Total Masuk (Hari)',
    'Total Jam Duty',
    'Surat Izin Disetujui (Hari)',
    'Surat Izin Menunggu (Hari)',
    'Dinas Luar (Kali)',
    'Dinas Luar (Hari)',
    'Tidak Masuk & Tidak Izin (Hari)',
    'Status Evaluasi',
  ];

  const rows = summaries.map((s) =>
    [
      s.employee.nip,
      s.employee.fullName,
      s.rankTitle,
      s.departmentName,
      periodStart,
      periodEnd,
      s.evaluatedDaysCount,
      s.presentDays,
      s.dutyHours.toFixed(2),
      s.izinDaysApproved,
      s.izinDaysPending,
      s.dinasLuarCount,
      s.dinasLuarDays,
      s.absentNoNoticeDays,
      s.disciplineLabel,
    ]
      .map(esc)
      .join(',')
  );

  const csv = ['\uFEFF' + headers.map(esc).join(','), ...rows].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `Rekap_Kehadiran_Izin_${periodStart}_${periodEnd}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
