import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { getMajorName } from '../data/defaults';
import { AttendanceRecord, MajorCode, PeriodFilter, SchoolConfig } from '../types';

export interface PdfReportOptions {
  config: SchoolConfig;
  records: AttendanceRecord[];
  periodFilter: PeriodFilter;
  periodLabel: string;
  audience: 'student' | 'teacher';
  majorFilter?: MajorCode | 'ALL';
  gradeFilter?: string;
  waliKelas?: string;
}

export function generateAttendancePdf(opts: PdfReportOptions): void {
  const {
    config,
    records,
    periodFilter,
    periodLabel,
    audience,
    majorFilter,
    gradeFilter,
    waliKelas,
  } = opts;

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();

  // Top Colorful 3D Accent Banner
  doc.setFillColor(5, 150, 105); // Emerald 600
  doc.rect(0, 0, pageW, 28, 'F');
  doc.setFillColor(2, 132, 199); // Sapphire 600 strip
  doc.rect(0, 28, pageW * 0.65, 3, 'F');
  doc.setFillColor(217, 119, 6); // Amber 600 strip
  doc.rect(pageW * 0.65, 28, pageW * 0.35, 3, 'F');

  // Official School Header Text
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.text(config.schoolName, 14, 11);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text(config.schoolAddress, 14, 17);
  doc.text(
    `Sistem Presensi Biometrik Wajah & Notifikasi WhatsApp Wali Murid  |  Tahun Ajaran ${config.academicYear} (${config.semester})`,
    14,
    22.5
  );

  // Report Title Box
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  const audienceTitle =
    audience === 'teacher'
      ? 'LAPORAN REKAP PRESENSI GURU'
      : majorFilter && majorFilter !== 'ALL'
        ? `LAPORAN REKAP PRESENSI MURID — ${getMajorName(majorFilter).toUpperCase()} (${majorFilter})`
        : 'LAPORAN REKAP PRESENSI MURID';
  doc.text(audienceTitle, 14, 40);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  const periodTitleMap: Record<PeriodFilter, string> = {
    harian: 'Harian',
    mingguan: 'Mingguan',
    bulanan: 'Bulanan',
    semester: 'Semester',
  };
  doc.text(`Periode: ${periodTitleMap[periodFilter]} (${periodLabel})`, 14, 46);

  if (audience === 'student' && gradeFilter && gradeFilter !== 'ALL') {
    doc.text(
      `Kelas / Rombel: ${gradeFilter} ${majorFilter && majorFilter !== 'ALL' ? majorFilter : ''}   |   Wali Kelas: ${waliKelas || '-'}`,
      14,
      51.5
    );
  } else if (audience === 'student' && waliKelas) {
    doc.text(`Wali Kelas: ${waliKelas}`, 14, 51.5);
  }

  // Colorful Summary KPI Strip
  const total = records.length;
  const tepatWaktu = records.filter((r) => r.status === 'Tepat Waktu' || r.status === 'Pulang Sesuai Batas').length;
  const terlambat = records.filter((r) => r.status === 'Terlambat' || r.status === 'Pulang Awal').length;
  const izinSakit = records.filter((r) => r.status === 'Sakit' || r.status === 'Izin').length;
  const alfa = records.filter((r) => r.status === 'Alfa').length;

  const kpiY = 56;
  const kpiCards = [
    { label: 'Total Log', val: String(total), bg: [241, 245, 249], fg: [15, 23, 42] },
    { label: 'Hadir / Tepat', val: String(tepatWaktu), bg: [209, 250, 229], fg: [6, 95, 70] },
    { label: 'Terlambat', val: String(terlambat), bg: [254, 243, 199], fg: [146, 64, 14] },
    { label: 'Sakit / Izin', val: String(izinSakit), bg: [224, 242, 254], fg: [7, 89, 133] },
    { label: 'Alfa', val: String(alfa), bg: [254, 226, 226], fg: [153, 27, 27] },
  ];

  const cardW = (pageW - 28 - 12) / 5;
  kpiCards.forEach((c, i) => {
    const x = 14 + i * (cardW + 3);
    doc.setFillColor(c.bg[0], c.bg[1], c.bg[2]);
    doc.roundedRect(x, kpiY, cardW, 14, 2, 2, 'F');
    doc.setTextColor(c.fg[0], c.fg[1], c.fg[2]);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.text(c.label, x + 3, kpiY + 5);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text(c.val, x + 3, kpiY + 11.5);
  });

  // Table Data
  const head =
    audience === 'teacher'
      ? [['No', 'Tanggal', 'Jam', 'NUPTK / Kode', 'Nama Guru', 'Mapel / Jam Ke', 'Jadwal', 'Status']]
      : [['No', 'Tanggal', 'Jam', 'NIS', 'Nama Murid', 'Kelas', 'Jenis', 'Status']];

  const body =
    records.length > 0
      ? records.map((r, i) =>
          audience === 'teacher'
            ? [
                String(i + 1),
                r.date,
                r.time,
                r.identifier,
                r.personName,
                `${r.subject || '-'}${r.periodNumber ? ` (Jam ${r.periodNumber})` : ''}`,
                r.scheduleCompliance || 'Sesuai Jadwal',
                r.status,
              ]
            : [
                String(i + 1),
                r.date,
                r.time,
                r.identifier,
                r.personName,
                r.classKey || `${r.major || ''}-${r.grade || ''}`,
                r.scanType,
                r.status,
              ]
        )
      : [[{ content: 'Belum ada data presensi pada periode ini.', colSpan: 8, styles: { halign: 'center' } }]];

  autoTable(doc, {
    startY: 75,
    head,
    body: body as string[][],
    theme: 'grid',
    styles: {
      fontSize: 8,
      cellPadding: 2.3,
      textColor: [30, 41, 59],
      lineColor: [203, 213, 225],
      lineWidth: 0.2,
    },
    headStyles: {
      fillColor: audience === 'teacher' ? [2, 132, 199] : [5, 150, 105],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
    didParseCell(data) {
      if (data.section === 'body' && data.column.index === 7) {
        const val = String(data.cell.raw || '');
        if (val === 'Tepat Waktu' || val === 'Pulang Sesuai Batas') {
          data.cell.styles.textColor = [6, 95, 70];
          data.cell.styles.fontStyle = 'bold';
        } else if (val === 'Terlambat' || val === 'Pulang Awal') {
          data.cell.styles.textColor = [180, 83, 9];
          data.cell.styles.fontStyle = 'bold';
        } else if (val === 'Alfa') {
          data.cell.styles.textColor = [185, 28, 28];
          data.cell.styles.fontStyle = 'bold';
        }
      }
    },
  });

  // Official Signature Block
  const finalY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 150;
  let sigY = finalY + 12;
  if (sigY > 245) {
    doc.addPage();
    sigY = 25;
  }

  const printedDate = new Date().toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(30, 41, 59);
  doc.text(`Sukodadi, ${printedDate}`, pageW - 68, sigY);

  const colY = sigY + 6;
  const showWali = audience === 'student' && Boolean(waliKelas);

  // Left: Kepala Sekolah
  doc.text('Mengetahui,', 14, colY);
  doc.setFont('helvetica', 'bold');
  doc.text('Kepala Sekolah', 14, colY + 4.5);
  doc.text(config.principalName, 14, colY + 24);
  doc.setDrawColor(100, 116, 139);
  doc.line(14, colY + 25.5, 68, colY + 25.5);

  if (showWali) {
    // Center: Wali Kelas
    doc.setFont('helvetica', 'normal');
    doc.text('Wali Kelas,', pageW / 2 - 22, colY);
    doc.setFont('helvetica', 'bold');
    doc.text(
      `${gradeFilter && gradeFilter !== 'ALL' ? gradeFilter : ''} ${majorFilter && majorFilter !== 'ALL' ? majorFilter : ''}`.trim() ||
        'Rombel',
      pageW / 2 - 22,
      colY + 4.5
    );
    doc.text(waliKelas || '-', pageW / 2 - 22, colY + 24);
    doc.line(pageW / 2 - 22, colY + 25.5, pageW / 2 + 28, colY + 25.5);
  }

  // Right: Pembuat / Pengelola
  doc.setFont('helvetica', 'normal');
  doc.text('Pembuat / Pengelola,', pageW - 68, colY);
  doc.setFont('helvetica', 'bold');
  doc.text('Admin Sistem Presensi', pageW - 68, colY + 4.5);
  doc.text(config.developerName, pageW - 68, colY + 24);
  doc.line(pageW - 68, colY + 25.5, pageW - 14, colY + 25.5);

  const safeFile = `Laporan_Absensi_${audience === 'teacher' ? 'Guru' : 'Murid'}_${majorFilter || 'ALL'}_${periodFilter}_${new Date().toISOString().slice(0, 10)}.pdf`;
  doc.save(safeFile);
}
