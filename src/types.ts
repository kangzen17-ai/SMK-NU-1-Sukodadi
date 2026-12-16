export type MajorCode = 'AK' | 'MP' | 'TEI' | 'TSM';
export type GradeLevel = 'X' | 'XI' | 'XII';
export type DayOfWeek = 'Senin' | 'Selasa' | 'Rabu' | 'Kamis' | 'Jumat' | 'Sabtu';
export type PersonType = 'student' | 'teacher';
export type FaceAngle = 'front' | 'left' | 'right';
export type ScanType = 'Masuk' | 'Pulang' | 'Jam Pelajaran';
export type RecordStatus = 'AKTIF' | 'NONAKTIF';
export type UserRole = 'ADMIN' | 'GURU';

export type AttendanceStatus =
  | 'Tepat Waktu'
  | 'Terlambat'
  | 'Pulang Awal'
  | 'Pulang Sesuai Batas'
  | 'Sakit'
  | 'Izin'
  | 'Alfa';

export type WaStatus = 'Terkirim' | 'Antrean' | 'Gagal' | 'Link Siap Kirim' | 'Tidak Perlu';

export type ScheduleCompliance =
  | 'Sesuai Jadwal'
  | 'Di Luar Jadwal Hari'
  | 'Di Luar Jadwal Jam'
  | 'Override Admin';

export interface MajorInfo {
  code: MajorCode;
  name: string;
  color: string;
  accentBg: string;
  accentText: string;
}

export interface ClassHomeroom {
  classKey: string; // e.g., "AK-X"
  major: MajorCode;
  grade: GradeLevel;
  waliKelas: string;
  status?: RecordStatus;
}

export interface PeriodSlot {
  period: number; // 1..8
  label: string;
  startTime: string; // HH:mm
  endTime: string;   // HH:mm
}

export interface FaceSample {
  angle: FaceAngle;
  descriptor: number[];
  thumbnail: string; // base64 data URL (disimpan lokal perangkat, TIDAK dikirim ke Sheets)
  capturedAt: string;
}

export interface Student {
  id: string;
  nis: string;
  name: string;
  classId?: string;
  major: MajorCode;
  grade: GradeLevel;
  parentPhone: string;
  parentName?: string;
  faceSamples: FaceSample[];
  biometricEnrolled?: boolean;
  biometricSampleCount?: number;
  status?: RecordStatus;
  createdAt: string;
}

export interface TeacherScheduleEntry {
  day: DayOfWeek;
  period: number; // 1..8
  classKey: string; // e.g. "AK-X"
}

export interface Teacher {
  id: string;
  nuptk: string;
  name: string;
  subject: string;
  phone?: string;
  teachingDays: DayOfWeek[];
  teachingHours: number[]; // 1..8
  scheduleEntries: TeacherScheduleEntry[];
  faceSamples: FaceSample[];
  biometricEnrolled?: boolean;
  biometricSampleCount?: number;
  status?: RecordStatus;
  createdAt: string;
}

export interface AttendanceRecord {
  id: string;
  personId: string;
  personType: PersonType;
  personName: string;
  identifier: string; // NIS or NUPTK
  major?: MajorCode;
  grade?: GradeLevel;
  classKey?: string;
  subject?: string;
  date: string; // YYYY-MM-DD
  time: string; // HH:mm:ss
  timestamp: number;
  scanType: ScanType;
  status: AttendanceStatus;
  confidence: number; // 0..100
  livenessPassed: boolean;
  periodNumber?: number;
  scheduleCompliance?: ScheduleCompliance;
  notes?: string;
  waStatus?: WaStatus;
  locationVerified?: boolean;
  locationDistanceMeters?: number;
  locationAccuracyMeters?: number;
}

export interface WhatsAppLog {
  id: string;
  attendanceId: string;
  studentId: string;
  studentName: string;
  classKey: string;
  parentPhone: string;
  message: string;
  gatewayMode: WaGatewayMode;
  status: Exclude<WaStatus, 'Tidak Perlu'>;
  timestamp: string;
  waLink: string;
  responseDetail?: string;
}

export type WaGatewayMode = 'direct_link' | 'fonnte' | 'wablas' | 'gas_webhook';

export interface LocationFenceConfig {
  enabled: boolean;
  schoolLat: number;
  schoolLng: number;
  radiusMeters: number;
  maxAccuracyMeters: number;
  requireSchoolPin: boolean;
  schoolPin: string;
  allowAdminBypass: boolean;
}

export interface SchoolConfig {
  schoolName: string;
  schoolAddress: string;
  principalName: string;
  developerName: string;
  academicYear: string;
  semester: 'Ganjil' | 'Genap';
  entryTimeLimit: string; // HH:mm
  exitTimeLimit: string;  // HH:mm
  activeDays: DayOfWeek[];
  periodSlots: PeriodSlot[];
  adminOverrideSchedule: boolean;
  faceMatchThreshold: number; // 55..95
  locationConfig: LocationFenceConfig;
  waConfig: {
    mode: WaGatewayMode;
    apiToken: string;
    apiUrl: string;
    autoSend: boolean;
    template: string;
  };
  syncConfig: {
    gasUrl: string;
    apiKey: string;
    lastSyncedAt?: string;
  };
}

export interface AuthUser {
  userId: string;
  username: string;
  fullName: string;
  role: UserRole;
  teacherId?: string;
  status?: RecordStatus;
  lastLogin?: string;
  createdAt?: string;
}

export interface ActivityLog {
  id: string;
  timestamp: string;
  userId: string;
  username: string;
  role: string;
  action: string;
  entity: string;
  entityId: string;
  summary: string;
  status: string;
}

export interface SecurityCheckItem {
  name: string;
  ok: boolean;
  detail: string;
}

export interface GitHubTableStatus {
  table: string;
  path: string;
  exists: boolean;
  rowCount: number;
  sha?: string;
}

export interface GitHubRepoSummary {
  fullName: string;
  owner: string;
  name: string;
  private: boolean;
  defaultBranch: string;
  htmlUrl: string;
}

export interface GitHubDbStatus {
  tokenConfigured: boolean;
  oauthConfigured: boolean;
  oauthConnected: boolean;
  githubLogin?: string;
  repoConfigured: boolean;
  owner: string;
  repo: string;
  branch: string;
  repoUrl?: string;
  tablesReady: boolean;
  tables: GitHubTableStatus[];
  message?: string;
}

export interface DbFeedbackState {
  state: 'idle' | 'loading' | 'success' | 'error';
  message: string;
}

export interface AppData {
  config: SchoolConfig;
  homerooms: ClassHomeroom[];
  students: Student[];
  teachers: Teacher[];
  attendance: AttendanceRecord[];
  waLogs: WhatsAppLog[];
}

export type NavTab = 'scanner' | 'dashboard' | 'schedule' | 'master' | 'admin';
export type PeriodFilter = 'harian' | 'mingguan' | 'bulanan' | 'semester';

