import * as XLSX from 'xlsx';
import { ALL_DAYS } from '../data/defaults';
import { DayOfWeek, GradeLevel, MajorCode, Student, Teacher } from '../types';
import { normalizeWaPhone } from './whatsapp';

export interface ParsedExcelSheet {
  headers: string[];
  rows: Record<string, string>[];
  fileName: string;
}

export type StudentFieldKey = 'nis' | 'name' | 'major' | 'grade' | 'classCombined' | 'parentPhone' | 'parentName';
export type TeacherFieldKey = 'nuptk' | 'name' | 'subject' | 'phone' | 'teachingDays' | 'teachingHours';

export async function parseExcelFile(file: File): Promise<ParsedExcelSheet> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });
  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) {
    throw new Error('File Excel tidak memiliki sheet.');
  }
  const sheet = workbook.Sheets[firstSheetName];
  const rawMatrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '' });

  // Find header row (first non-empty row with >= 2 filled cells)
  let headerIdx = 0;
  for (let i = 0; i < Math.min(10, rawMatrix.length); i++) {
    const filled = (rawMatrix[i] || []).filter((c) => String(c ?? '').trim() !== '').length;
    if (filled >= 2) {
      headerIdx = i;
      break;
    }
  }

  const rawHeaders = (rawMatrix[headerIdx] || []).map((h, idx) => {
    const label = String(h ?? '').trim();
    return label || `Kolom_${idx + 1}`;
  });

  const rows: Record<string, string>[] = [];
  for (let r = headerIdx + 1; r < rawMatrix.length; r++) {
    const rowArr = rawMatrix[r] || [];
    const hasData = rowArr.some((cell) => String(cell ?? '').trim() !== '');
    if (!hasData) continue;
    const obj: Record<string, string> = {};
    rawHeaders.forEach((h, cIdx) => {
      obj[h] = String(rowArr[cIdx] ?? '').trim();
    });
    rows.push(obj);
  }

  return { headers: rawHeaders, rows, fileName: file.name };
}

export function autoMapStudentColumns(headers: string[]): Record<StudentFieldKey, string> {
  const find = (patterns: RegExp[]) =>
    headers.find((h) => patterns.some((rx) => rx.test(h.toLowerCase()))) || '';

  return {
    nis: find([/\bnis\b/, /nisn/, /induk/, /\bid\b/, /nomor/]),
    name: find([/nama\s*siswa/, /nama\s*murid/, /nama\s*lengkap/, /\bnama\b/, /student/, /name/]),
    major: find([/jurusan/, /komli/, /konsentrasi/, /keahlian/, /prodi/, /major/]),
    grade: find([/tingkat/, /grade/, /^kelas$/]),
    classCombined: find([/rombel/, /kelas\s*jurusan/, /kelas/]),
    parentPhone: find([/wa/, /whatsapp/, /ortu/, /wali/, /\bhp\b/, /telp/, /phone/, /kontak/]),
    parentName: find([/nama\s*wali/, /nama\s*ortu/, /orang\s*tua/]),
  };
}

export function autoMapTeacherColumns(headers: string[]): Record<TeacherFieldKey, string> {
  const find = (patterns: RegExp[]) =>
    headers.find((h) => patterns.some((rx) => rx.test(h.toLowerCase()))) || '';

  return {
    nuptk: find([/nuptk/, /\bnip\b/, /kode\s*guru/, /\bkode\b/, /pegawai/, /\bid\b/]),
    name: find([/nama\s*guru/, /nama\s*lengkap/, /\bnama\b/, /teacher/, /name/]),
    subject: find([/mapel/, /mata\s*pelajaran/, /pelajaran/, /bidang/, /subject/]),
    phone: find([/wa/, /hp/, /telp/, /phone/]),
    teachingDays: find([/hari/, /day/]),
    teachingHours: find([/jam/, /hour/, /slot/]),
  };
}

export function parseMajorValue(raw: string): MajorCode | null {
  const v = raw.toUpperCase().trim();
  if (!v) return null;
  if (v.includes('AKUNTANSI') || /\bAK\b/.test(v) || v.startsWith('AK')) return 'AK';
  if (v.includes('MANAJEMEN') || v.includes('PERKANTORAN') || v.includes('OTKP') || /\bMP\b/.test(v)) return 'MP';
  if (v.includes('ELEKTRONIKA') || v.includes('TEI')) return 'TEI';
  if (v.includes('SEPEDA MOTOR') || v.includes('OTOMOTIF') || v.includes('TBSM') || v.includes('TSM')) return 'TSM';
  return null;
}

export function parseGradeValue(raw: string): GradeLevel | null {
  const v = raw.toUpperCase().trim();
  if (!v) return null;
  if (/\bXII\b/.test(v) || v.includes('12')) return 'XII';
  if (/\bXI\b/.test(v) || v.includes('11')) return 'XI';
  if (/\bX\b/.test(v) || v.includes('10')) return 'X';
  return null;
}

export function mapRowsToStudents(
  rows: Record<string, string>[],
  mapping: Record<StudentFieldKey, string>,
  existingStudents: Student[]
): {
  valid: Student[];
  duplicates: number;
  invalidRows: Array<{ rowNum: number; reason: string }>;
} {
  const existingNis = new Set(existingStudents.map((s) => s.nis.trim().toLowerCase()));
  const seenNis = new Set<string>();
  const valid: Student[] = [];
  const invalidRows: Array<{ rowNum: number; reason: string }> = [];
  let duplicates = 0;
  const today = new Date().toISOString().slice(0, 10);

  rows.forEach((row, idx) => {
    const rowNum = idx + 2;
    const name = (row[mapping.name] || '').trim();
    const nis = (row[mapping.nis] || '').trim() || `IMP-${Date.now().toString().slice(-4)}-${idx + 1}`;
    const rawMajor = row[mapping.major] || row[mapping.classCombined] || '';
    const rawGrade = row[mapping.grade] || row[mapping.classCombined] || '';
    const major = parseMajorValue(rawMajor);
    const grade = parseGradeValue(rawGrade);
    const parentPhone = normalizeWaPhone(row[mapping.parentPhone] || '');
    const parentName = (row[mapping.parentName] || '').trim();

    if (!name) {
      invalidRows.push({ rowNum, reason: 'Nama murid kosong' });
      return;
    }
    if (!major || !grade) {
      invalidRows.push({
        rowNum,
        reason: `Kelas/Komli tidak dikenali ("${rawGrade} ${rawMajor}")`,
      });
      return;
    }

    const nisKey = nis.toLowerCase();
    if (existingNis.has(nisKey) || seenNis.has(nisKey)) {
      duplicates++;
      return;
    }
    seenNis.add(nisKey);

    valid.push({
      id: `stu-imp-${Date.now()}-${idx}`,
      nis,
      name,
      major,
      grade,
      parentPhone: parentPhone || '628000000000',
      parentName: parentName || undefined,
      faceSamples: [],
      createdAt: today,
    });
  });

  return { valid, duplicates, invalidRows };
}

export function mapRowsToTeachers(
  rows: Record<string, string>[],
  mapping: Record<TeacherFieldKey, string>,
  existingTeachers: Teacher[]
): {
  valid: Teacher[];
  duplicates: number;
  invalidRows: Array<{ rowNum: number; reason: string }>;
} {
  const existingNuptk = new Set(existingTeachers.map((t) => t.nuptk.trim().toLowerCase()));
  const seenNuptk = new Set<string>();
  const valid: Teacher[] = [];
  const invalidRows: Array<{ rowNum: number; reason: string }> = [];
  let duplicates = 0;
  const today = new Date().toISOString().slice(0, 10);

  rows.forEach((row, idx) => {
    const rowNum = idx + 2;
    const name = (row[mapping.name] || '').trim();
    const nuptk = (row[mapping.nuptk] || '').trim() || `GURU-${idx + 100}`;
    const subject = (row[mapping.subject] || '').trim() || 'Mata Pelajaran Umum';
    const phone = normalizeWaPhone(row[mapping.phone] || '');
    const rawDays = (row[mapping.teachingDays] || '').trim();
    const rawHours = (row[mapping.teachingHours] || '').trim();

    if (!name) {
      invalidRows.push({ rowNum, reason: 'Nama guru kosong' });
      return;
    }

    const key = nuptk.toLowerCase();
    if (existingNuptk.has(key) || seenNuptk.has(key)) {
      duplicates++;
      return;
    }
    seenNuptk.add(key);

    const parsedDays: DayOfWeek[] = rawDays
      ? ALL_DAYS.filter((d) => rawDays.toLowerCase().includes(d.toLowerCase()))
      : ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat'];

    const parsedHours: number[] = rawHours
      ? Array.from(new Set((rawHours.match(/[1-8]/g) || []).map((n) => Number(n)))).sort()
      : [1, 2, 3, 4];

    valid.push({
      id: `tch-imp-${Date.now()}-${idx}`,
      nuptk,
      name,
      subject,
      phone: phone || undefined,
      teachingDays: parsedDays.length > 0 ? parsedDays : ['Senin', 'Selasa', 'Rabu'],
      teachingHours: parsedHours.length > 0 ? parsedHours : [1, 2, 3, 4],
      scheduleEntries: [],
      faceSamples: [],
      createdAt: today,
    });
  });

  return { valid, duplicates, invalidRows };
}

export function downloadSampleExcel(type: 'student' | 'teacher'): void {
  const wb = XLSX.utils.book_new();
  if (type === 'student') {
    const sample = [
      {
        NIS: '20261099',
        'Nama Lengkap': 'Nadia Putri Lestari',
        'Konsentrasi Keahlian': 'Akuntansi',
        Kelas: 'X',
        'No WA Wali Murid': '081234567890',
        'Nama Wali': 'Ibu Suryani',
      },
      {
        NIS: '20263099',
        'Nama Lengkap': 'Rizky Pratama',
        'Konsentrasi Keahlian': 'TEI',
        Kelas: 'XI',
        'No WA Wali Murid': '085612345678',
        'Nama Wali': 'Bpk. Ahmad',
      },
    ];
    const ws = XLSX.utils.json_to_sheet(sample);
    XLSX.utils.book_append_sheet(wb, ws, 'Data_Murid');
    XLSX.writeFile(wb, 'Template_Impor_Murid_SMKNU1Sukodadi.xlsx');
  } else {
    const sample = [
      {
        'NUPTK / Kode': '198901012015011009',
        'Nama Guru': 'Drs. H. Sulaiman, M.Pd.',
        'Mata Pelajaran': 'Pendidikan Agama Islam',
        'No WA': '081234500111',
        'Hari Mengajar': 'Senin, Rabu, Jumat',
        'Jam Ke': '1, 2, 3, 4',
      },
    ];
    const ws = XLSX.utils.json_to_sheet(sample);
    XLSX.utils.book_append_sheet(wb, ws, 'Data_Guru');
    XLSX.writeFile(wb, 'Template_Impor_Guru_SMKNU1Sukodadi.xlsx');
  }
}
