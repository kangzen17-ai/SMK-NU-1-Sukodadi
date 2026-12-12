import {
  AttendanceRecord,
  AttendanceStatus,
  DayOfWeek,
  PeriodFilter,
  PeriodSlot,
  ScanType,
  ScheduleCompliance,
  SchoolConfig,
  Teacher,
} from '../types';

const INDONESIAN_DAYS = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'] as const;
const INDONESIAN_MONTHS = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
] as const;

export function getIndonesianDay(date: Date = new Date()): string {
  return INDONESIAN_DAYS[date.getDay()];
}

export function formatIndonesianFullDate(date: Date = new Date()): string {
  const day = INDONESIAN_DAYS[date.getDay()];
  const dateNum = date.getDate();
  const month = INDONESIAN_MONTHS[date.getMonth()];
  const year = date.getFullYear();
  return `${day}, ${dateNum} ${month} ${year}`;
}

export function formatTimeHMS(date: Date = new Date()): string {
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  const ss = String(date.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

export function getTodayDateStr(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getNowTimeStr(): string {
  return formatTimeHMS(new Date());
}

export function timeToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map((x) => Number(x) || 0);
  return h * 60 + m;
}

export function detectCurrentPeriodSlot(
  hhmm: string,
  slots: PeriodSlot[]
): PeriodSlot | null {
  const mins = timeToMinutes(hhmm);
  for (const s of slots) {
    if (mins >= timeToMinutes(s.startTime) && mins <= timeToMinutes(s.endTime)) {
      return s;
    }
  }
  return null;
}

export function evaluateAttendanceStatus(
  scanType: ScanType,
  timeStr: string,
  config: SchoolConfig
): AttendanceStatus {
  const scanMins = timeToMinutes(timeStr.slice(0, 5));
  if (scanType === 'Pulang') {
    const exitMins = timeToMinutes(config.exitTimeLimit);
    return scanMins < exitMins ? 'Pulang Awal' : 'Pulang Sesuai Batas';
  }
  const entryMins = timeToMinutes(config.entryTimeLimit);
  return scanMins <= entryMins ? 'Tepat Waktu' : 'Terlambat';
}

export function evaluateTeacherSchedule(
  teacher: Teacher,
  dayName: string,
  periodNumber: number | undefined,
  config: SchoolConfig
): {
  compliant: boolean;
  compliance: ScheduleCompliance;
  warningText?: string;
} {
  if (config.adminOverrideSchedule) {
    return {
      compliant: true,
      compliance: 'Override Admin',
      warningText: 'Diizinkan melalui Override Admin',
    };
  }

  const isSchoolActiveDay = config.activeDays.includes(dayName as DayOfWeek);
  const isTeacherDay = teacher.teachingDays.includes(dayName as DayOfWeek);

  if (!isSchoolActiveDay || !isTeacherDay) {
    return {
      compliant: false,
      compliance: 'Di Luar Jadwal Hari',
      warningText: `Guru tidak terjadwal mengajar pada hari ${dayName}`,
    };
  }

  if (periodNumber) {
    const isTeacherHour = teacher.teachingHours.includes(periodNumber);
    if (!isTeacherHour) {
      return {
        compliant: false,
        compliance: 'Di Luar Jadwal Jam',
        warningText: `Di luar jadwal mengajar Guru (Jam ke-${periodNumber} tidak aktif)`,
      };
    }
  }

  return {
    compliant: true,
    compliance: 'Sesuai Jadwal',
  };
}

export function filterRecordsByPeriod(
  records: AttendanceRecord[],
  period: PeriodFilter,
  refDateStr: string
): { filtered: AttendanceRecord[]; label: string } {
  const refDate = new Date(`${refDateStr}T00:00:00`);
  if (Number.isNaN(refDate.getTime())) {
    return { filtered: records, label: refDateStr };
  }

  if (period === 'harian') {
    return {
      filtered: records.filter((r) => r.date === refDateStr),
      label: refDateStr,
    };
  }

  if (period === 'mingguan') {
    // Monday to Sunday window containing refDate
    const day = refDate.getDay(); // 0 Sun..6 Sat
    const diffToMonday = day === 0 ? -6 : 1 - day;
    const start = new Date(refDate);
    start.setDate(refDate.getDate() + diffToMonday);
    const end = new Date(start);
    end.setDate(start.getDate() + 6);
    const startStr = start.toISOString().slice(0, 10);
    const endStr = end.toISOString().slice(0, 10);
    return {
      filtered: records.filter((r) => r.date >= startStr && r.date <= endStr),
      label: `${startStr} s.d. ${endStr}`,
    };
  }

  if (period === 'bulanan') {
    const ym = refDateStr.slice(0, 7); // YYYY-MM
    const monthName = refDate.toLocaleDateString('id-ID', {
      month: 'long',
      year: 'numeric',
    });
    return {
      filtered: records.filter((r) => r.date.startsWith(ym)),
      label: monthName,
    };
  }

  // Semester (6 months window: Jan-Jun Genap, Jul-Dec Ganjil)
  const year = refDate.getFullYear();
  const month = refDate.getMonth() + 1;
  const isGanjil = month >= 7;
  const startStr = isGanjil ? `${year}-07-01` : `${year}-01-01`;
  const endStr = isGanjil ? `${year}-12-31` : `${year}-06-30`;
  return {
    filtered: records.filter((r) => r.date >= startStr && r.date <= endStr),
    label: `Semester ${isGanjil ? 'Ganjil' : 'Genap'} ${year}`,
  };
}
