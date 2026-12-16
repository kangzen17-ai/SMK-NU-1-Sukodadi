import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle,
  Download,
  Edit3,
  ExternalLink,
  GraduationCap,
  Loader2,
  MessageCircle,
  RefreshCw,
  Search,
  UserCheck,
  Users,
} from 'lucide-react';
import { getMajorInfo, getMajorName, GRADES, MAJORS } from '../data/defaults';
import {
  AppData,
  AttendanceRecord,
  AttendanceStatus,
  GradeLevel,
  MajorCode,
  PeriodFilter,
  WhatsAppLog,
} from '../types';
import {
  filterRecordsByPeriod,
  getNowTimeStr,
  getTodayDateStr,
} from '../utils/attendanceLogic';
import { generateAttendancePdf } from '../utils/pdfReport';
import { formatDistance } from '../utils/geolocation';
import { dispatchWhatsAppNotification } from '../utils/whatsapp';
import { LiveClock } from './LiveClock';

interface DashboardViewProps {
  data: AppData;
  isAdmin: boolean;
  isAuthenticated?: boolean;
  onUpdateWaliKelas: (classKey: string, waliName: string) => Promise<void> | void;
  onAddAttendance: (record: AttendanceRecord, waLog?: WhatsAppLog) => Promise<void> | void;
  onQueryAttendance?: (filters: {
    date?: string;
    startDate?: string;
    endDate?: string;
    classKey?: string;
    personId?: string;
    personType?: string;
  }) => Promise<AttendanceRecord[]>;
}

export function DashboardView({
  data,
  isAdmin,
  isAuthenticated = false,
  onUpdateWaliKelas,
  onAddAttendance,
  onQueryAttendance,
}: DashboardViewProps) {
  const [audience, setAudience] = useState<'student' | 'teacher'>('student');
  const [periodFilter, setPeriodFilter] = useState<PeriodFilter>('harian');
  const [refDate, setRefDate] = useState<string>(getTodayDateStr());
  const [selectedMajor, setSelectedMajor] = useState<MajorCode | 'ALL'>('ALL');
  const [selectedGrade, setSelectedGrade] = useState<GradeLevel | 'ALL'>('ALL');
  const [selectedStudentId, setSelectedStudentId] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  // Remote query & DB feedback state
  const [remoteAttendance, setRemoteAttendance] = useState<AttendanceRecord[] | null>(null);
  const [dbBusy, setDbBusy] = useState(false);
  const [dbNotice, setDbNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Inline Wali Kelas editing
  const [editingWaliKey, setEditingWaliKey] = useState<string | null>(null);
  const [waliDraft, setWaliDraft] = useState('');

  // Quick manual status modal/form
  const [manualStudentId, setManualStudentId] = useState<string>('');
  const [manualStatus, setManualStatus] = useState<AttendanceStatus>('Izin');
  const [manualNotes, setManualNotes] = useState('');
  const [manualFeedback, setManualFeedback] = useState<{
    text: string;
    waLink?: string;
  } | null>(null);

  const activeStudents = useMemo(
    () => data.students.filter((s) => s.status !== 'NONAKTIF'),
    [data.students]
  );

  const sourceAttendance = remoteAttendance ?? data.attendance;

  const { filtered: periodRecords, label: periodLabel } = useMemo(
    () => filterRecordsByPeriod(sourceAttendance, periodFilter, refDate),
    [sourceAttendance, periodFilter, refDate]
  );

  const activeHomeroom = useMemo(() => {
    if (selectedMajor === 'ALL' || selectedGrade === 'ALL') return null;
    const key = `${selectedMajor}-${selectedGrade}`;
    return data.homerooms.find((h) => h.classKey === key) ?? null;
  }, [data.homerooms, selectedMajor, selectedGrade]);

  const filteredRecords = useMemo(() => {
    return periodRecords
      .filter((r) => r.personType === audience)
      .filter((r) => {
        if (audience === 'teacher') return true;
        if (selectedMajor !== 'ALL' && r.major !== selectedMajor) return false;
        if (selectedGrade !== 'ALL' && r.grade !== selectedGrade) return false;
        if (selectedStudentId !== 'ALL' && r.personId !== selectedStudentId) return false;
        return true;
      })
      .filter((r) => {
        if (!searchQuery.trim()) return true;
        const q = searchQuery.toLowerCase();
        return (
          r.personName.toLowerCase().includes(q) ||
          r.identifier.toLowerCase().includes(q) ||
          (r.classKey || '').toLowerCase().includes(q) ||
          (r.subject || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.timestamp - a.timestamp);
  }, [audience, periodRecords, searchQuery, selectedGrade, selectedMajor, selectedStudentId]);

  // Summary Stats
  const stats = useMemo(() => {
    const total = filteredRecords.length;
    const hadir = filteredRecords.filter(
      (r) => r.status === 'Tepat Waktu' || r.status === 'Pulang Sesuai Batas'
    ).length;
    const terlambat = filteredRecords.filter(
      (r) => r.status === 'Terlambat' || r.status === 'Pulang Awal'
    ).length;
    const sakitIzin = filteredRecords.filter(
      (r) => r.status === 'Sakit' || r.status === 'Izin'
    ).length;
    const alfa = filteredRecords.filter((r) => r.status === 'Alfa').length;
    const pct = total > 0 ? Math.round(((hadir + terlambat) / total) * 100) : 0;
    return { total, hadir, terlambat, sakitIzin, alfa, pct };
  }, [filteredRecords]);

  // Major Breakdown Cards (AK, MP, TEI, TSM)
  const majorBreakdown = useMemo(() => {
    const studentPeriod = periodRecords.filter((r) => r.personType === 'student');
    return MAJORS.map((m) => {
      const mStudents = activeStudents.filter((s) => s.major === m.code);
      const mLogs = studentPeriod.filter((r) => r.major === m.code);
      const hadirCount = mLogs.filter(
        (r) =>
          r.status === 'Tepat Waktu' ||
          r.status === 'Terlambat' ||
          r.status === 'Pulang Sesuai Batas'
      ).length;
      const pct = mLogs.length > 0 ? Math.round((hadirCount / mLogs.length) * 100) : 0;
      return {
        ...m,
        studentCount: mStudents.length,
        logCount: mLogs.length,
        hadirCount,
        pct,
      };
    });
  }, [activeStudents, periodRecords]);

  // Students eligible for manual status entry in current view
  const classStudents = useMemo(() => {
    return activeStudents.filter((s) => {
      if (selectedMajor !== 'ALL' && s.major !== selectedMajor) return false;
      if (selectedGrade !== 'ALL' && s.grade !== selectedGrade) return false;
      return true;
    });
  }, [activeStudents, selectedGrade, selectedMajor]);

  const handleQueryRemoteHistory = async () => {
    if (!onQueryAttendance || !isAuthenticated) {
      setDbNotice({
        type: 'err',
        text: 'Silakan login terlebih dahulu untuk mengambil riwayat langsung dari Database GitHub.',
      });
      return;
    }
    setDbBusy(true);
    setDbNotice(null);
    try {
      const classKey =
        audience === 'student' && selectedMajor !== 'ALL' && selectedGrade !== 'ALL'
          ? `${selectedMajor}-${selectedGrade}`
          : undefined;
      const rows = await onQueryAttendance({
        date: periodFilter === 'harian' && refDate ? refDate : undefined,
        classKey,
        personId:
          audience === 'student' && selectedStudentId !== 'ALL' ? selectedStudentId : undefined,
        personType: audience,
      });
      setRemoteAttendance(rows);
      setDbNotice({
        type: 'ok',
        text: `Berhasil memuat ${rows.length} baris riwayat dari tabel ABSENSI (GitHub).`,
      });
    } catch (err) {
      setDbNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal mengambil riwayat dari Database GitHub.',
      });
    } finally {
      setDbBusy(false);
    }
  };

  const handleDownloadPdf = () => {
    generateAttendancePdf({
      config: data.config,
      records: filteredRecords,
      periodFilter,
      periodLabel,
      audience,
      majorFilter: selectedMajor,
      gradeFilter: selectedGrade,
      waliKelas: activeHomeroom?.waliKelas,
    });
  };

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const stu = activeStudents.find((s) => s.id === (manualStudentId || classStudents[0]?.id));
    if (!stu) return;

    setDbBusy(true);
    setDbNotice(null);
    try {
      const today = refDate || getTodayDateStr();
      const time = getNowTimeStr();
      const classKey = `${stu.major}-${stu.grade}`;
      const homeroom = data.homerooms.find((h) => h.classKey === classKey);

      const record: AttendanceRecord = {
        id: `att-man-${Date.now()}`,
        personId: stu.id,
        personType: 'student',
        personName: stu.name,
        identifier: stu.nis,
        major: stu.major,
        grade: stu.grade,
        classKey,
        date: today,
        time,
        timestamp: Date.now(),
        scanType: 'Masuk',
        status: manualStatus,
        confidence: 100,
        livenessPassed: true,
        notes: manualNotes.trim() || `Dicatat manual (${manualStatus})`,
      };

      const waLog = await dispatchWhatsAppNotification(
        stu,
        record,
        homeroom?.waliKelas || '-',
        data.config
      );
      record.waStatus = waLog.status;
      await onAddAttendance(record, waLog);
      setRemoteAttendance(null);
      setManualNotes('');
      setManualFeedback({
        text: `Status ${manualStatus} untuk ${stu.name} (${classKey}) tersimpan ke Database GitHub. WA Wali: ${waLog.status}.`,
        waLink: waLog.waLink,
      });
    } catch (err) {
      setDbNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal menyimpan presensi manual ke database.',
      });
    } finally {
      setDbBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Kop Dasbor Rekap (Teks Jelas & Kontras Tinggi) */}
      <div className="card-3d rounded-2xl p-5 bg-gradient-to-r from-emerald-700 via-teal-700 to-sky-700 text-white border-emerald-800">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1">
            <div className="text-xs font-semibold text-emerald-100">
              {data.config.schoolName} · Tahun Ajaran {data.config.academicYear} ({data.config.semester})
            </div>
            <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-white">
              Dasbor Rekap Presensi {audience === 'student' ? 'Murid' : 'Guru'}
            </h1>
            <p className="text-xs sm:text-sm text-white/90">
              Kepala Sekolah: {data.config.principalName} · Pengelola: {data.config.developerName}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0 self-start lg:self-center">
            <LiveClock variant="compact" />
            <button
              type="button"
              onClick={handleDownloadPdf}
              className="btn-3d-amber px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold flex items-center gap-2 cursor-pointer shrink-0"
            >
              <Download className="w-4 h-4" />
              <span>Unduh PDF Berwarna</span>
            </button>
          </div>
        </div>
      </div>

      {/* Bar Filter Sederhana */}
      <div className="card-3d rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          {/* Audience Switcher */}
          <div className="inline-flex p-1 rounded-xl bg-slate-100 border border-slate-200">
            <button
              type="button"
              onClick={() => setAudience('student')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
                audience === 'student'
                  ? 'bg-white text-emerald-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <GraduationCap className="w-4 h-4" />
              <span>Rekap Murid</span>
            </button>
            <button
              type="button"
              onClick={() => setAudience('teacher')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
                audience === 'teacher'
                  ? 'bg-white text-sky-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Users className="w-4 h-4" />
              <span>Rekap Guru</span>
            </button>
          </div>

          {/* Multi-Period Filter */}
          <div className="inline-flex p-1 rounded-xl bg-slate-100 border border-slate-200">
            {(['harian', 'mingguan', 'bulanan', 'semester'] as PeriodFilter[]).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setPeriodFilter(p)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold capitalize cursor-pointer ${
                  periodFilter === p
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {p}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-slate-600">Tanggal:</span>
          <input
            type="date"
            aria-label="Tanggal Referensi Rekap"
            value={refDate}
            onChange={(e) => {
              setRefDate(e.target.value);
              setRemoteAttendance(null);
            }}
            className="px-3 py-1.5 rounded-xl border border-slate-300 bg-white text-xs font-semibold font-mono-num text-slate-800"
          />

          {audience === 'student' && (
            <select
              aria-label="Filter Siswa"
              value={selectedStudentId}
              onChange={(e) => {
                setSelectedStudentId(e.target.value);
                setRemoteAttendance(null);
              }}
              className="px-3 py-1.5 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-800 max-w-[200px]"
            >
              <option value="ALL">Semua Murid</option>
              {classStudents.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.grade} {s.major})
                </option>
              ))}
            </select>
          )}

          {onQueryAttendance && (
            <button
              type="button"
              disabled={dbBusy || !isAuthenticated}
              onClick={() => void handleQueryRemoteHistory()}
              className="btn-3d-sapphire px-3 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              {dbBusy ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5" />
              )}
              <span>{dbBusy ? 'Memuat...' : 'Muat Riwayat GitHub'}</span>
            </button>
          )}
        </div>
      </div>

      {dbNotice && (
        <div
          className={`rounded-xl px-4 py-2.5 border flex items-center justify-between gap-2 text-xs font-medium ${
            dbNotice.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          <div className="flex items-center gap-2">
            {dbNotice.type === 'ok' ? (
              <CheckCircle className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            )}
            <span>{dbNotice.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setDbNotice(null)}
            className="text-xs font-bold underline cursor-pointer"
          >
            Tutup
          </button>
        </div>
      )}

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
        <div className="card-3d rounded-2xl p-4">
          <div className="text-xs font-medium text-slate-500">Total Presensi ({periodFilter})</div>
          <div className="text-2xl font-extrabold font-mono-num text-slate-900 mt-1">
            {stats.total}
          </div>
          <div className="text-[11px] text-slate-500 mt-1 truncate">{periodLabel}</div>
        </div>
        <div className="card-3d rounded-2xl p-4 bg-emerald-50/40">
          <div className="text-xs font-medium text-emerald-700">Hadir / Tepat Waktu</div>
          <div className="text-2xl font-extrabold font-mono-num text-emerald-800 mt-1">
            {stats.hadir}
          </div>
          <div className="text-[11px] text-emerald-700 mt-1 font-mono-num">
            {stats.pct}% tingkat kehadiran
          </div>
        </div>
        <div className="card-3d rounded-2xl p-4 bg-amber-50/40">
          <div className="text-xs font-medium text-amber-700">Terlambat / Pulang Awal</div>
          <div className="text-2xl font-extrabold font-mono-num text-amber-800 mt-1">
            {stats.terlambat}
          </div>
          <div className="text-[11px] text-amber-700 mt-1">Melewati batas jam</div>
        </div>
        <div className="card-3d rounded-2xl p-4 bg-sky-50/40">
          <div className="text-xs font-medium text-sky-700">Sakit / Izin</div>
          <div className="text-2xl font-extrabold font-mono-num text-sky-800 mt-1">
            {stats.sakitIzin}
          </div>
          <div className="text-[11px] text-sky-700 mt-1">Dengan keterangan</div>
        </div>
        <div className="card-3d rounded-2xl p-4 bg-rose-50/40 col-span-2 sm:col-span-1">
          <div className="text-xs font-medium text-rose-700">Alfa</div>
          <div className="text-2xl font-extrabold font-mono-num text-rose-800 mt-1">
            {stats.alfa}
          </div>
          <div className="text-[11px] text-rose-700 mt-1">Tanpa keterangan</div>
        </div>
      </div>

      {/* Student Major & Class Selector + Wali Kelas Kop */}
      {audience === 'student' && (
        <div className="space-y-4">
          {/* 4 Major Cards (AK, MP, TEI, TSM) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            {majorBreakdown.map((m) => {
              const active = selectedMajor === m.code;
              return (
                <button
                  key={m.code}
                  type="button"
                  onClick={() => setSelectedMajor(active ? 'ALL' : m.code)}
                  className={`card-3d card-3d-interactive rounded-2xl p-4 text-left cursor-pointer ${
                    active ? 'ring-2 ring-emerald-500 border-emerald-500' : ''
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold px-2.5 py-0.5 rounded-lg bg-slate-100 text-slate-800">
                      {m.code}
                    </span>
                    <span className="text-xs font-mono-num font-bold text-slate-600">
                      {m.studentCount} Murid
                    </span>
                  </div>
                  <div className="font-bold text-slate-900 text-sm mt-2">{m.name}</div>
                  <div className="mt-3 flex items-center justify-between text-xs text-slate-600">
                    <span>Kehadiran ({periodFilter})</span>
                    <span className="font-mono-num font-bold text-slate-900">
                      {m.hadirCount}/{m.logCount} ({m.pct}%)
                    </span>
                  </div>
                  <div className="w-full h-2 bg-slate-100 rounded-full mt-1.5 overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all"
                      style={{ width: `${m.pct}%`, backgroundColor: m.color }}
                    />
                  </div>
                </button>
              );
            })}
          </div>

          {/* Class Grade Selector + Active Class Homeroom Kop */}
          <div className="card-3d rounded-2xl p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold text-slate-700 mr-1">Filter Kelas:</span>
              <button
                type="button"
                onClick={() => setSelectedMajor('ALL')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold border cursor-pointer ${
                  selectedMajor === 'ALL'
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-700 border-slate-300'
                }`}
              >
                Semua Komli
              </button>
              {MAJORS.map((m) => (
                <button
                  key={m.code}
                  type="button"
                  onClick={() => setSelectedMajor(m.code)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold border cursor-pointer ${
                    selectedMajor === m.code
                      ? 'bg-emerald-600 text-white border-emerald-700'
                      : 'bg-white text-slate-700 border-slate-300'
                  }`}
                >
                  {m.code}
                </button>
              ))}
              <span className="text-slate-300 mx-1">|</span>
              <button
                type="button"
                onClick={() => setSelectedGrade('ALL')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold border cursor-pointer ${
                  selectedGrade === 'ALL'
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-700 border-slate-300'
                }`}
              >
                Semua Tingkat
              </button>
              {GRADES.map((g) => (
                <button
                  key={g}
                  type="button"
                  onClick={() => setSelectedGrade(g)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold border cursor-pointer ${
                    selectedGrade === g
                      ? 'bg-sky-600 text-white border-sky-700'
                      : 'bg-white text-slate-700 border-slate-300'
                  }`}
                >
                  Kelas {g}
                </button>
              ))}
            </div>

            {activeHomeroom ? (
              <div className="flex flex-wrap items-center gap-3 bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-2.5">
                <div>
                  <div className="text-[11px] font-semibold text-emerald-700">
                    Kop Kelas {activeHomeroom.grade} {getMajorName(activeHomeroom.major)}
                  </div>
                  {editingWaliKey === activeHomeroom.classKey ? (
                    <div className="flex items-center gap-2 mt-1">
                      <input
                        type="text"
                        value={waliDraft}
                        onChange={(e) => setWaliDraft(e.target.value)}
                        className="px-2.5 py-1 rounded-lg border border-emerald-300 text-xs bg-white font-semibold"
                      />
                      <button
                        type="button"
                        disabled={dbBusy}
                        onClick={async () => {
                          setDbBusy(true);
                          setDbNotice(null);
                          try {
                            await onUpdateWaliKelas(activeHomeroom.classKey, waliDraft.trim());
                            setEditingWaliKey(null);
                            setDbNotice({
                              type: 'ok',
                              text: `Wali kelas ${activeHomeroom.classKey} berhasil disimpan ke Database GitHub.`,
                            });
                          } catch (err) {
                            setDbNotice({
                              type: 'err',
                              text:
                                err instanceof Error
                                  ? err.message
                                  : 'Gagal memperbarui wali kelas.',
                            });
                          } finally {
                            setDbBusy(false);
                          }
                        }}
                        className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-xs font-bold cursor-pointer disabled:opacity-60"
                      >
                        {dbBusy ? 'Menyimpan...' : 'Simpan'}
                      </button>
                    </div>
                  ) : (
                    <div className="text-sm font-bold text-emerald-950">
                      Wali Kelas: {activeHomeroom.waliKelas || 'Belum diatur'}
                    </div>
                  )}
                </div>
                {isAdmin && editingWaliKey !== activeHomeroom.classKey && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingWaliKey(activeHomeroom.classKey);
                      setWaliDraft(activeHomeroom.waliKelas);
                    }}
                    className="p-1.5 rounded-lg bg-white border border-emerald-200 text-emerald-700 hover:bg-emerald-100 cursor-pointer"
                    title="Edit Nama Wali Kelas"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ) : (
              <div className="text-xs text-slate-500">
                Pilih Komli & Tingkat Kelas (contoh: AK + Kelas X) untuk melihat kop & cetak rekap per Wali Kelas.
              </div>
            )}
          </div>
        </div>
      )}

      {/* Main Content Split: Table + Quick Manual Entry */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <div
          className={`${audience === 'student' ? 'xl:col-span-8' : 'xl:col-span-12'} card-3d rounded-2xl p-5 space-y-4`}
        >
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Rincian Data Presensi ({filteredRecords.length} baris)
              </h2>
              <p className="text-xs text-slate-500">
                Periode: {periodLabel}
              </p>
            </div>
            <div className="relative w-full sm:w-64">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari nama, NIS, kelas..."
                className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 text-xs focus:outline-none focus:border-emerald-500"
              />
            </div>
          </div>

          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-100 text-slate-700 border-b border-slate-200">
                  <th className="py-3 px-3 font-bold">Tanggal & Jam</th>
                  <th className="py-3 px-3 font-bold">
                    {audience === 'student' ? 'NIS / Nama Murid' : 'NUPTK / Nama Guru'}
                  </th>
                  <th className="py-3 px-3 font-bold">
                    {audience === 'student' ? 'Kelas' : 'Mapel & Jam Ke'}
                  </th>
                  <th className="py-3 px-3 font-bold">Jenis</th>
                  <th className="py-3 px-3 font-bold">Status</th>
                  <th className="py-3 px-3 font-bold text-right">
                    {audience === 'student' ? 'WA Wali' : 'Jadwal'}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredRecords.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-500">
                      Belum ada data presensi untuk filter dan periode yang dipilih.
                    </td>
                  </tr>
                ) : (
                  filteredRecords.map((r) => (
                    <tr key={r.id} className="hover:bg-slate-50/80">
                      <td className="py-2.5 px-3 font-mono-num whitespace-nowrap">
                        <div className="font-semibold text-slate-900">{r.date}</div>
                        <div className="text-[11px] text-slate-500">{r.time} WIB</div>
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-bold text-slate-900">{r.personName}</div>
                        <div className="text-[11px] font-mono-num text-slate-500">
                          {r.identifier}
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        {audience === 'student' ? (
                          <span className="font-semibold text-slate-800">
                            {r.classKey || `${r.major}-${r.grade}`}
                          </span>
                        ) : (
                          <div>
                            <div className="font-semibold text-slate-800">{r.subject || '-'}</div>
                            {r.periodNumber && (
                              <div className="text-[11px] text-slate-500">
                                Jam ke-{r.periodNumber}
                              </div>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 font-medium text-slate-700">{r.scanType}</td>
                      <td className="py-2.5 px-3">
                        <span
                          className={`inline-block font-bold px-2 py-0.5 rounded-md ${
                            r.status === 'Tepat Waktu' || r.status === 'Pulang Sesuai Batas'
                              ? 'bg-emerald-100 text-emerald-800'
                              : r.status === 'Terlambat' || r.status === 'Pulang Awal'
                                ? 'bg-amber-100 text-amber-800'
                                : r.status === 'Alfa'
                                  ? 'bg-rose-100 text-rose-800'
                                  : 'bg-sky-100 text-sky-800'
                          }`}
                        >
                          {r.status}
                        </span>
                        {r.locationDistanceMeters !== undefined && (
                          <div className="text-[10px] font-mono-num text-slate-500 mt-0.5">
                            {r.locationVerified ? 'Lokasi Sah' : 'Mode Admin'} ·{' '}
                            {formatDistance(r.locationDistanceMeters)}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap">
                        {audience === 'student' ? (
                          <span className="text-[11px] font-semibold text-slate-700">
                            {r.waStatus || 'Link Siap Kirim'}
                          </span>
                        ) : (
                          <span
                            className={`text-[11px] font-bold ${
                              r.scheduleCompliance === 'Sesuai Jadwal' ||
                              r.scheduleCompliance === 'Override Admin'
                                ? 'text-emerald-700'
                                : 'text-amber-700'
                            }`}
                          >
                            {r.scheduleCompliance || 'Sesuai Jadwal'}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Manual Status Input (Sakit / Izin / Alfa) with WA Notification */}
        {audience === 'student' && (
          <div className="xl:col-span-4 card-3d rounded-2xl p-5 space-y-4">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-sky-100 text-sky-700 flex items-center justify-center">
                <UserCheck className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  Input Manual Sakit / Izin / Alfa
                </h2>
                <p className="text-[11px] text-slate-500">
                  Otomatis memicu notifikasi WA Wali Murid
                </p>
              </div>
            </div>

            <form onSubmit={handleManualSubmit} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Pilih Murid ({classStudents.length} tersedia)
                </label>
                <select
                  value={manualStudentId || classStudents[0]?.id || ''}
                  onChange={(e) => setManualStudentId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white"
                  required
                >
                  {classStudents.length === 0 ? (
                    <option value="">Belum ada data murid</option>
                  ) : (
                    classStudents.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.grade} {s.major})
                      </option>
                    ))
                  )}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Status Kehadiran
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {(['Sakit', 'Izin', 'Alfa'] as AttendanceStatus[]).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setManualStatus(st)}
                      className={`py-2 rounded-xl text-xs font-bold border cursor-pointer ${
                        manualStatus === st
                          ? st === 'Alfa'
                            ? 'bg-rose-600 text-white border-rose-700'
                            : 'bg-sky-600 text-white border-sky-700'
                          : 'bg-white text-slate-700 border-slate-300'
                      }`}
                    >
                      {st}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Keterangan / Catatan
                </label>
                <input
                  type="text"
                  value={manualNotes}
                  onChange={(e) => setManualNotes(e.target.value)}
                  placeholder="Contoh: Surat izin orang tua"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                />
              </div>

              <button
                type="submit"
                disabled={classStudents.length === 0 || dbBusy}
                className="btn-3d-sapphire w-full py-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
              >
                {dbBusy ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <CheckCircle className="w-4 h-4" />
                )}
                <span>{dbBusy ? 'Menyimpan ke GitHub...' : 'Simpan & Siapkan WA Wali'}</span>
              </button>
            </form>

            {manualFeedback && (
              <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 space-y-2 text-xs text-emerald-900">
                <div className="flex items-start gap-2">
                  <MessageCircle className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <span>{manualFeedback.text}</span>
                </div>
                {manualFeedback.waLink && (
                  <a
                    href={manualFeedback.waLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn-3d-emerald w-full py-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5"
                  >
                    <span>Kirim Pesan WhatsApp Sekarang</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                )}
              </div>
            )}

            {/* Homeroom Quick Directory */}
            <div className="pt-2 border-t border-slate-200">
              <div className="text-xs font-bold text-slate-800 mb-2">
                Daftar Wali Kelas (12 Rombel)
              </div>
              <div className="max-h-48 overflow-y-auto divide-y divide-slate-100 text-xs">
                {data.homerooms.map((h) => (
                  <div key={h.classKey} className="py-1.5 flex items-center justify-between gap-2">
                    <span className="font-bold text-slate-700">{h.classKey}</span>
                    <span className="text-slate-500 truncate">{h.waliKelas || 'Belum diatur'}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
