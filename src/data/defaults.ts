import {
  AppData,
  ClassHomeroom,
  DayOfWeek,
  GradeLevel,
  MajorCode,
  MajorInfo,
  PeriodSlot,
  SchoolConfig,
} from '../types';

export const MAJORS: MajorInfo[] = [
  {
    code: 'AK',
    name: 'Akuntansi',
    color: '#059669',
    accentBg: 'bg-emerald-50',
    accentText: 'text-emerald-800',
  },
  {
    code: 'MP',
    name: 'Manajemen Perkantoran',
    color: '#0284C7',
    accentBg: 'bg-sky-50',
    accentText: 'text-sky-800',
  },
  {
    code: 'TEI',
    name: 'Teknik Elektronika Industri',
    color: '#D97706',
    accentBg: 'bg-amber-50',
    accentText: 'text-amber-800',
  },
  {
    code: 'TSM',
    name: 'Teknik Sepeda Motor',
    color: '#DC2626',
    accentBg: 'bg-rose-50',
    accentText: 'text-rose-800',
  },
];

export const GRADES: GradeLevel[] = ['X', 'XI', 'XII'];

export const ALL_DAYS: DayOfWeek[] = [
  'Senin',
  'Selasa',
  'Rabu',
  'Kamis',
  'Jumat',
  'Sabtu',
];

export const DEFAULT_PERIOD_SLOTS: PeriodSlot[] = [
  { period: 1, label: 'Jam ke-1', startTime: '07:00', endTime: '07:45' },
  { period: 2, label: 'Jam ke-2', startTime: '07:45', endTime: '08:30' },
  { period: 3, label: 'Jam ke-3', startTime: '08:30', endTime: '09:15' },
  { period: 4, label: 'Jam ke-4', startTime: '09:30', endTime: '10:15' },
  { period: 5, label: 'Jam ke-5', startTime: '10:15', endTime: '11:00' },
  { period: 6, label: 'Jam ke-6', startTime: '11:00', endTime: '11:45' },
  { period: 7, label: 'Jam ke-7', startTime: '12:30', endTime: '13:15' },
  { period: 8, label: 'Jam ke-8', startTime: '13:15', endTime: '14:00' },
];

export const DEFAULT_HOMEROOMS: ClassHomeroom[] = [
  { classKey: 'AK-X', major: 'AK', grade: 'X', waliKelas: '' },
  { classKey: 'AK-XI', major: 'AK', grade: 'XI', waliKelas: '' },
  { classKey: 'AK-XII', major: 'AK', grade: 'XII', waliKelas: '' },
  { classKey: 'MP-X', major: 'MP', grade: 'X', waliKelas: '' },
  { classKey: 'MP-XI', major: 'MP', grade: 'XI', waliKelas: '' },
  { classKey: 'MP-XII', major: 'MP', grade: 'XII', waliKelas: '' },
  { classKey: 'TEI-X', major: 'TEI', grade: 'X', waliKelas: '' },
  { classKey: 'TEI-XI', major: 'TEI', grade: 'XI', waliKelas: '' },
  { classKey: 'TEI-XII', major: 'TEI', grade: 'XII', waliKelas: '' },
  { classKey: 'TSM-X', major: 'TSM', grade: 'X', waliKelas: '' },
  { classKey: 'TSM-XI', major: 'TSM', grade: 'XI', waliKelas: '' },
  { classKey: 'TSM-XII', major: 'TSM', grade: 'XII', waliKelas: '' },
];

export const DEFAULT_WA_TEMPLATE =
  `Assalamu'alaikum Wr. Wb.\nYth. Bapak/Ibu Wali Murid dari *{nama}* ({nis}).\n\nKami informasikan presensi putra/putri Anda di *{sekolah}*:\n- Kelas: {kelas} ({komli})\n- Wali Kelas: {wali_kelas}\n- Jenis Presensi: {jenis}\n- Tanggal & Jam: {tanggal}, {waktu} WIB\n- Status: *{status}*\n\nTerima kasih atas perhatian Bapak/Ibu.\nWassalamu'alaikum Wr. Wb.`;

export const DEFAULT_CONFIG: SchoolConfig = {
  schoolName: 'SMK NU 1 SUKODADI',
  schoolAddress: 'Jl. Panglima Sudirman No. 45, Sukodadi, Lamongan, Jawa Timur',
  principalName: 'Khoerusalam, SE.,MM.',
  developerName: 'Zeni Isfranto, SE.,M.Pd.,Gr.',
  academicYear: '2026/2027',
  semester: 'Ganjil',
  entryTimeLimit: '07:00',
  exitTimeLimit: '14:00',
  activeDays: ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'],
  periodSlots: DEFAULT_PERIOD_SLOTS,
  adminOverrideSchedule: false,
  faceMatchThreshold: 72,
  locationConfig: {
    enabled: true,
    schoolLat: -7.0958,
    schoolLng: 112.3133,
    radiusMeters: 100,
    maxAccuracyMeters: 150,
    requireSchoolPin: false,
    schoolPin: '1945',
    allowAdminBypass: true,
  },
  waConfig: {
    mode: 'direct_link',
    apiToken: '',
    apiUrl: '',
    autoSend: true,
    template: DEFAULT_WA_TEMPLATE,
  },
  syncConfig: {
    gasUrl: '',
    apiKey: '',
  },
  adminCredentials: {
    username: 'admin',
    password: 'admin123',
  },
};

export function createInitialSeedData(): AppData {
  return {
    config: DEFAULT_CONFIG,
    homerooms: DEFAULT_HOMEROOMS,
    students: [],
    teachers: [],
    attendance: [],
    waLogs: [],
  };
}

export function getMajorName(code: MajorCode): string {
  return MAJORS.find((m) => m.code === code)?.name ?? code;
}

export function getMajorInfo(code: MajorCode): MajorInfo {
  return MAJORS.find((m) => m.code === code) ?? MAJORS[0];
}
