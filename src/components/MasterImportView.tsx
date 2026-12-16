import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Edit3,
  ExternalLink,
  FileSpreadsheet,
  Loader2,
  MessageCircle,
  Power,
  RotateCcw,
  Search,
  Upload,
  UserPlus,
  X,
} from 'lucide-react';
import { GRADES, MAJORS } from '../data/defaults';
import { AppData, GradeLevel, MajorCode, Student, Teacher } from '../types';
import {
  autoMapStudentColumns,
  autoMapTeacherColumns,
  downloadSampleExcel,
  mapRowsToStudents,
  mapRowsToTeachers,
  ParsedExcelSheet,
  parseExcelFile,
  StudentFieldKey,
  TeacherFieldKey,
} from '../utils/excelImport';
import { normalizeWaPhone } from '../utils/whatsapp';

interface MasterImportViewProps {
  data: AppData;
  isAdmin: boolean;
  onAddStudent: (s: Student) => Promise<void> | void;
  onUpdateStudent: (s: Student) => Promise<void> | void;
  onDeactivateStudent: (id: string) => Promise<void> | void;
  onReactivateStudent: (id: string) => Promise<void> | void;
  onBulkImportStudents: (list: Student[]) => Promise<void> | void;
  onAddTeacher: (t: Teacher) => Promise<void> | void;
  onUpdateTeacher: (t: Teacher) => Promise<void> | void;
  onDeactivateTeacher: (id: string) => Promise<void> | void;
  onReactivateTeacher: (id: string) => Promise<void> | void;
  onBulkImportTeachers: (list: Teacher[]) => Promise<void> | void;
  onMarkWaSent: (logId: string) => void;
  onRequireAdmin: () => void;
}

export function MasterImportView({
  data,
  isAdmin,
  onAddStudent,
  onUpdateStudent,
  onDeactivateStudent,
  onReactivateStudent,
  onBulkImportStudents,
  onAddTeacher,
  onUpdateTeacher,
  onDeactivateTeacher,
  onReactivateTeacher,
  onBulkImportTeachers,
  onMarkWaSent,
  onRequireAdmin,
}: MasterImportViewProps) {
  const [subTab, setSubTab] = useState<'students' | 'teachers' | 'import' | 'walogs'>('import');
  const [search, setSearch] = useState('');
  const [majorFilter, setMajorFilter] = useState<MajorCode | 'ALL'>('ALL');
  const [showInactive, setShowInactive] = useState(false);

  const [dbBusy, setDbBusy] = useState(false);
  const [dbFeedback, setDbFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Quick Add / Edit Student
  const [editingStudentId, setEditingStudentId] = useState<string | null>(null);
  const [newStuNis, setNewStuNis] = useState('');
  const [newStuName, setNewStuName] = useState('');
  const [newStuMajor, setNewStuMajor] = useState<MajorCode>('AK');
  const [newStuGrade, setNewStuGrade] = useState<GradeLevel>('X');
  const [newStuPhone, setNewStuPhone] = useState('');
  const [newStuParentName, setNewStuParentName] = useState('');

  // Quick Add / Edit Teacher
  const [editingTeacherId, setEditingTeacherId] = useState<string | null>(null);
  const [newTchNuptk, setNewTchNuptk] = useState('');
  const [newTchName, setNewTchName] = useState('');
  const [newTchSubject, setNewTchSubject] = useState('');
  const [newTchPhone, setNewTchPhone] = useState('');

  // Excel Free-Format Importer States
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [importTarget, setImportTarget] = useState<'student' | 'teacher'>('student');
  const [parsedSheet, setParsedSheet] = useState<ParsedExcelSheet | null>(null);
  const [stuMapping, setStuMapping] = useState<Record<StudentFieldKey, string>>({
    nis: '',
    name: '',
    major: '',
    grade: '',
    classCombined: '',
    parentPhone: '',
    parentName: '',
  });
  const [tchMapping, setTchMapping] = useState<Record<TeacherFieldKey, string>>({
    nuptk: '',
    name: '',
    subject: '',
    phone: '',
    teachingDays: '',
    teachingHours: '',
  });
  const [importMessage, setImportMessage] = useState<string>('');
  const [importError, setImportError] = useState<string>('');

  const homeroomMap = useMemo(() => {
    const m = new Map<string, string>();
    data.homerooms.forEach((h) => m.set(h.classKey, h.waliKelas));
    return m;
  }, [data.homerooms]);

  const runDbTask = async (fn: () => Promise<void> | void, successText: string) => {
    setDbBusy(true);
    setDbFeedback(null);
    try {
      await fn();
      setDbFeedback({ type: 'ok', text: successText });
    } catch (err) {
      setDbFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Operasi Database GitHub gagal.',
      });
    } finally {
      setDbBusy(false);
    }
  };

  const handleFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportError('');
    setImportMessage('');
    try {
      const sheet = await parseExcelFile(file);
      setParsedSheet(sheet);
      if (importTarget === 'student') {
        setStuMapping(autoMapStudentColumns(sheet.headers));
      } else {
        setTchMapping(autoMapTeacherColumns(sheet.headers));
      }
    } catch (err) {
      setImportError(
        err instanceof Error ? err.message : 'Gagal membaca file Excel/CSV.'
      );
    }
    e.target.value = '';
  };

  const importPreview = useMemo(() => {
    if (!parsedSheet) return null;
    if (importTarget === 'student') {
      return mapRowsToStudents(parsedSheet.rows, stuMapping, data.students);
    }
    return mapRowsToTeachers(parsedSheet.rows, tchMapping, data.teachers);
  }, [data.students, data.teachers, importTarget, parsedSheet, stuMapping, tchMapping]);

  const handleCommitImport = async () => {
    if (!importPreview) return;
    if (!isAdmin) {
      onRequireAdmin();
      return;
    }
    setImportError('');
    setImportMessage('');
    if (importTarget === 'student') {
      const valid = importPreview.valid as Student[];
      if (valid.length === 0) {
        setImportError('Tidak ada baris valid untuk diimpor.');
        return;
      }
      setDbBusy(true);
      try {
        await onBulkImportStudents(valid);
        setImportMessage(
          `Berhasil mengimpor ${valid.length} data murid ke Database GitHub (${importPreview.duplicates} duplikat dilewati, ${importPreview.invalidRows.length} baris tidak valid).`
        );
        setParsedSheet(null);
      } catch (err) {
        setImportError(err instanceof Error ? err.message : 'Gagal mengimpor data murid.');
      } finally {
        setDbBusy(false);
      }
    } else {
      const valid = importPreview.valid as Teacher[];
      if (valid.length === 0) {
        setImportError('Tidak ada baris valid untuk diimpor.');
        return;
      }
      setDbBusy(true);
      try {
        await onBulkImportTeachers(valid);
        setImportMessage(
          `Berhasil mengimpor ${valid.length} data guru ke Database GitHub (${importPreview.duplicates} duplikat dilewati, ${importPreview.invalidRows.length} baris tidak valid).`
        );
        setParsedSheet(null);
      } catch (err) {
        setImportError(err instanceof Error ? err.message : 'Gagal mengimpor data guru.');
      } finally {
        setDbBusy(false);
      }
    }
  };

  const filteredStudents = useMemo(() => {
    return data.students
      .filter((s) => (showInactive ? true : s.status !== 'NONAKTIF'))
      .filter((s) => (majorFilter === 'ALL' ? true : s.major === majorFilter))
      .filter((s) => {
        if (!search.trim()) return true;
        const q = search.toLowerCase();
        return (
          s.name.toLowerCase().includes(q) ||
          s.nis.toLowerCase().includes(q) ||
          `${s.grade} ${s.major}`.toLowerCase().includes(q)
        );
      });
  }, [data.students, majorFilter, search, showInactive]);

  const filteredTeachers = useMemo(() => {
    return data.teachers
      .filter((t) => (showInactive ? true : t.status !== 'NONAKTIF'))
      .filter((t) => {
        if (!search.trim()) return true;
        const q = search.toLowerCase();
        return (
          t.name.toLowerCase().includes(q) ||
          t.nuptk.toLowerCase().includes(q) ||
          t.subject.toLowerCase().includes(q)
        );
      });
  }, [data.teachers, search, showInactive]);

  const resetStudentForm = () => {
    setEditingStudentId(null);
    setNewStuNis('');
    setNewStuName('');
    setNewStuMajor('AK');
    setNewStuGrade('X');
    setNewStuPhone('');
    setNewStuParentName('');
  };

  const resetTeacherForm = () => {
    setEditingTeacherId(null);
    setNewTchNuptk('');
    setNewTchName('');
    setNewTchSubject('');
    setNewTchPhone('');
  };

  const handleStudentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) {
      onRequireAdmin();
      return;
    }
    if (!newStuNis.trim() || !newStuName.trim()) return;

    if (editingStudentId) {
      const existing = data.students.find((s) => s.id === editingStudentId);
      if (!existing) return;
      const updated: Student = {
        ...existing,
        nis: newStuNis.trim(),
        name: newStuName.trim(),
        major: newStuMajor,
        grade: newStuGrade,
        classId: `${newStuMajor}-${newStuGrade}`,
        parentPhone: normalizeWaPhone(newStuPhone) || existing.parentPhone || '628000000000',
        parentName: newStuParentName.trim() || undefined,
      };
      await runDbTask(
        () => onUpdateStudent(updated),
        `Data murid "${updated.name}" berhasil diperbarui di Database GitHub.`
      );
      resetStudentForm();
    } else {
      const created: Student = {
        id: `stu-${Date.now()}`,
        nis: newStuNis.trim(),
        name: newStuName.trim(),
        classId: `${newStuMajor}-${newStuGrade}`,
        major: newStuMajor,
        grade: newStuGrade,
        parentPhone: normalizeWaPhone(newStuPhone) || '628000000000',
        parentName: newStuParentName.trim() || undefined,
        faceSamples: [],
        biometricEnrolled: false,
        biometricSampleCount: 0,
        status: 'AKTIF',
        createdAt: new Date().toISOString().slice(0, 10),
      };
      await runDbTask(
        () => onAddStudent(created),
        `Murid "${created.name}" berhasil ditambahkan ke Database GitHub.`
      );
      resetStudentForm();
    }
  };

  const handleTeacherSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) {
      onRequireAdmin();
      return;
    }
    if (!newTchNuptk.trim() || !newTchName.trim()) return;

    if (editingTeacherId) {
      const existing = data.teachers.find((t) => t.id === editingTeacherId);
      if (!existing) return;
      const updated: Teacher = {
        ...existing,
        nuptk: newTchNuptk.trim(),
        name: newTchName.trim(),
        subject: newTchSubject.trim() || existing.subject,
        phone: normalizeWaPhone(newTchPhone) || undefined,
      };
      await runDbTask(
        () => onUpdateTeacher(updated),
        `Data guru "${updated.name}" berhasil diperbarui di Database GitHub.`
      );
      resetTeacherForm();
    } else {
      const created: Teacher = {
        id: `tch-${Date.now()}`,
        nuptk: newTchNuptk.trim(),
        name: newTchName.trim(),
        subject: newTchSubject.trim() || 'Mata Pelajaran',
        phone: normalizeWaPhone(newTchPhone) || undefined,
        teachingDays: ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat'],
        teachingHours: [1, 2, 3, 4],
        scheduleEntries: [],
        faceSamples: [],
        biometricEnrolled: false,
        biometricSampleCount: 0,
        status: 'AKTIF',
        createdAt: new Date().toISOString().slice(0, 10),
      };
      await runDbTask(
        () => onAddTeacher(created),
        `Guru "${created.name}" berhasil ditambahkan ke Database GitHub.`
      );
      resetTeacherForm();
    }
  };

  return (
    <div className="space-y-5">
      <div className="card-3d rounded-2xl p-5 bg-gradient-to-r from-emerald-700 via-teal-700 to-sky-700 text-white border-emerald-800">
        <div className="space-y-1">
          <div className="text-xs font-semibold text-emerald-100">
            {data.config.schoolName} · Manajemen Data & Notifikasi
          </div>
          <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-white">
            Data Master, Impor Excel Bebas Format & Log WhatsApp
          </h1>
          <p className="text-xs sm:text-sm text-white/90">
            Kelola data Murid (AK, MP, TEI, TSM) terhubung ke Kelas, data Guru, impor file Excel, dan pantau log WA Wali Murid.
          </p>
        </div>
      </div>

      {dbBusy && (
        <div className="rounded-xl bg-sky-50 border border-sky-200 px-4 py-3 text-xs font-semibold text-sky-900 flex items-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin text-sky-600" />
          <span>Menyinkronkan perubahan ke Database GitHub...</span>
        </div>
      )}

      {dbFeedback && (
        <div
          className={`rounded-xl px-4 py-3 border text-xs font-semibold flex items-center justify-between gap-2 ${
            dbFeedback.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          <div className="flex items-center gap-2">
            {dbFeedback.type === 'ok' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            )}
            <span>{dbFeedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setDbFeedback(null)}
            className="text-xs font-bold underline cursor-pointer"
          >
            Tutup
          </button>
        </div>
      )}

      <div className="card-3d rounded-2xl p-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'import', label: 'Impor Excel Bebas Format' },
              {
                id: 'students',
                label: `Data Murid (${data.students.filter((s) => s.status !== 'NONAKTIF').length})`,
              },
              {
                id: 'teachers',
                label: `Data Guru (${data.teachers.filter((t) => t.status !== 'NONAKTIF').length})`,
              },
              { id: 'walogs', label: `Log WA (${data.waLogs.length})` },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer transition-colors ${
                subTab === t.id
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {(subTab === 'students' || subTab === 'teachers') && (
          <label className="inline-flex items-center gap-2 px-3 py-1.5 text-xs font-semibold text-slate-600 cursor-pointer">
            <input
              type="checkbox"
              checked={showInactive}
              onChange={(e) => setShowInactive(e.target.checked)}
              className="accent-emerald-600 w-3.5 h-3.5"
            />
            <span>Tampilkan Nonaktif</span>
          </label>
        )}
      </div>

      {/* TAB 1: FLEXIBLE EXCEL IMPORTER */}
      {subTab === 'import' && (
        <div className="card-3d rounded-2xl p-6 space-y-6">
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="w-11 h-11 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                <FileSpreadsheet className="w-6 h-6" />
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Impor Excel (.xlsx, .xls, .csv) dengan Pemetaan Kolom Otomatis & Manual
                </h2>
                <p className="text-xs text-slate-600 max-w-2xl">
                  Nama kolom maupun urutan kolom bebas (contoh: &quot;Nama Siswa&quot;, &quot;Rombel&quot;, &quot;Jurusan&quot;, &quot;HP Ortu&quot;). Anda dapat meninjau pratinjau data dan deteksi duplikat sebelum menyimpan ke Database GitHub.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => downloadSampleExcel('student')}
                className="btn-3d-neutral px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Contoh Excel Murid</span>
              </button>
              <button
                type="button"
                onClick={() => downloadSampleExcel('teacher')}
                className="btn-3d-neutral px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Contoh Excel Guru</span>
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <span className="text-xs font-bold text-slate-700">Target Impor:</span>
            <button
              type="button"
              onClick={() => {
                setImportTarget('student');
                if (parsedSheet) setStuMapping(autoMapStudentColumns(parsedSheet.headers));
              }}
              className={`px-4 py-2 rounded-xl text-xs font-bold border cursor-pointer ${
                importTarget === 'student'
                  ? 'bg-emerald-600 text-white border-emerald-700'
                  : 'bg-white text-slate-700 border-slate-300'
              }`}
            >
              Data Murid
            </button>
            <button
              type="button"
              onClick={() => {
                setImportTarget('teacher');
                if (parsedSheet) setTchMapping(autoMapTeacherColumns(parsedSheet.headers));
              }}
              className={`px-4 py-2 rounded-xl text-xs font-bold border cursor-pointer ${
                importTarget === 'teacher'
                  ? 'bg-sky-600 text-white border-sky-700'
                  : 'bg-white text-slate-700 border-slate-300'
              }`}
            >
              Data Guru
            </button>

            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="btn-3d-sapphire px-5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-2 cursor-pointer ml-auto"
            >
              <Upload className="w-4 h-4" />
              <span>Pilih File Excel / CSV</span>
            </button>
            <input
              ref={fileRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              onChange={handleFilePick}
              className="hidden"
            />
          </div>

          {importMessage && (
            <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-3 text-xs font-semibold text-emerald-900 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              <span>{importMessage}</span>
            </div>
          )}
          {importError && (
            <div className="rounded-xl bg-rose-50 border border-rose-200 px-4 py-3 text-xs font-semibold text-rose-900 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-rose-600" />
              <span>{importError}</span>
            </div>
          )}

          {parsedSheet && importPreview && (
            <div className="space-y-5 pt-2 border-t border-slate-200">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-sm font-bold text-slate-900">
                  File: {parsedSheet.fileName} ({parsedSheet.rows.length} baris terbaca)
                </div>
                <div className="text-xs font-semibold text-slate-600">
                  Valid: <span className="text-emerald-700 font-bold">{importPreview.valid.length}</span> ·
                  Duplikat: <span className="text-amber-700 font-bold">{importPreview.duplicates}</span> ·
                  Error: <span className="text-rose-700 font-bold">{importPreview.invalidRows.length}</span>
                </div>
              </div>

              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3">
                <div className="text-xs font-bold text-slate-800">
                  Pemetaan Kolom (Sesuaikan jika otomatis belum tepat)
                </div>
                {importTarget === 'student' ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    {(
                      [
                        { key: 'name', label: 'Nama Murid *' },
                        { key: 'nis', label: 'NIS / NISN' },
                        { key: 'major', label: 'Konsentrasi Keahlian (AK/MP/TEI/TSM)' },
                        { key: 'grade', label: 'Tingkat Kelas (X/XI/XII)' },
                        { key: 'classCombined', label: 'Kolom Kelas Gabungan (opsional)' },
                        { key: 'parentPhone', label: 'No. WA Wali Murid' },
                        { key: 'parentName', label: 'Nama Wali Murid (opsional)' },
                      ] as Array<{ key: StudentFieldKey; label: string }>
                    ).map((f) => (
                      <div key={f.key}>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          {f.label}
                        </label>
                        <select
                          value={stuMapping[f.key]}
                          onChange={(e) =>
                            setStuMapping((prev) => ({ ...prev, [f.key]: e.target.value }))
                          }
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs bg-white"
                        >
                          <option value="">-- Tidak Dipetakan --</option>
                          {parsedSheet.headers.map((h) => (
                            <option key={h} value={h}>
                              {h}
                            </option>
                          ))}
                        </select>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {(
                      [
                        { key: 'name', label: 'Nama Guru *' },
                        { key: 'nuptk', label: 'NUPTK / NIP / Kode' },
                        { key: 'subject', label: 'Mata Pelajaran' },
                        { key: 'phone', label: 'No. WA Guru' },
                        { key: 'teachingDays', label: 'Hari Mengajar' },
                        { key: 'teachingHours', label: 'Jam Mengajar (1-8)' },
                      ] as Array<{ key: TeacherFieldKey; label: string }>
                    ).map((f) => (
                      <div key={f.key}>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          {f.label}
                        </label>
                        <select
                          value={tchMapping[f.key]}
                          onChange={(e) =>
                            setTchMapping((prev) => ({ ...prev, [f.key]: e.target.value }))
                          }
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs bg-white"
                        >
                          <option value="">-- Tidak Dipetakan --</option>
                          {parsedSheet.headers.map((h) => (
                            <option key={h} value={h}>
                              {h}
                            </option>
                          ))}
                        </select>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="overflow-x-auto rounded-xl border border-slate-200 max-h-64">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-100 text-slate-700 border-b border-slate-200">
                      <th className="py-2 px-3 font-bold">No</th>
                      <th className="py-2 px-3 font-bold">ID / NIS / NUPTK</th>
                      <th className="py-2 px-3 font-bold">Nama</th>
                      <th className="py-2 px-3 font-bold">
                        {importTarget === 'student' ? 'Kelas & Komli' : 'Mata Pelajaran'}
                      </th>
                      <th className="py-2 px-3 font-bold">
                        {importTarget === 'student' ? 'WA Wali Murid' : 'Hari & Jam'}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {importPreview.valid.slice(0, 20).map((item, i) => (
                      <tr key={i}>
                        <td className="py-2 px-3 font-mono-num">{i + 1}</td>
                        <td className="py-2 px-3 font-mono-num">
                          {'nis' in item ? item.nis : item.nuptk}
                        </td>
                        <td className="py-2 px-3 font-bold text-slate-900">{item.name}</td>
                        <td className="py-2 px-3">
                          {'major' in item ? `${item.grade} ${item.major}` : item.subject}
                        </td>
                        <td className="py-2 px-3 font-mono-num">
                          {'parentPhone' in item
                            ? `+${item.parentPhone}`
                            : `${item.teachingDays.join(', ')} (Jam ${item.teachingHours.join(',')})`}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {importPreview.invalidRows.length > 0 && (
                <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs text-amber-900">
                  <div className="font-bold mb-1">
                    Catatan Validasi ({importPreview.invalidRows.length} baris dilewati):
                  </div>
                  <ul className="list-disc pl-5 space-y-0.5">
                    {importPreview.invalidRows.slice(0, 5).map((r, idx) => (
                      <li key={idx}>
                        Baris {r.rowNum}: {r.reason}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setParsedSheet(null)}
                  className="btn-3d-neutral px-4 py-2 rounded-xl text-xs font-bold cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={dbBusy}
                  onClick={() => void handleCommitImport()}
                  className="btn-3d-emerald px-5 py-2.5 rounded-xl text-xs font-bold flex items-center gap-2 cursor-pointer disabled:opacity-60"
                >
                  {dbBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                  <span>Impor {importPreview.valid.length} Data Valid Sekarang</span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: STUDENTS MASTER */}
      {subTab === 'students' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-8 card-3d rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setMajorFilter('ALL')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                    majorFilter === 'ALL'
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-700'
                  }`}
                >
                  Semua
                </button>
                {MAJORS.map((m) => (
                  <button
                    key={m.code}
                    type="button"
                    onClick={() => setMajorFilter(m.code)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                      majorFilter === m.code
                        ? 'bg-emerald-600 text-white'
                        : 'bg-slate-100 text-slate-700'
                    }`}
                  >
                    {m.code}
                  </button>
                ))}
              </div>
              <div className="relative w-full sm:w-56">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Cari murid..."
                  className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 text-xs"
                />
              </div>
            </div>

            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-100 text-slate-700 border-b border-slate-200">
                    <th className="py-2.5 px-3 font-bold">NIS</th>
                    <th className="py-2.5 px-3 font-bold">Nama Murid</th>
                    <th className="py-2.5 px-3 font-bold">Kelas & Wali</th>
                    <th className="py-2.5 px-3 font-bold">WA Wali Murid</th>
                    <th className="py-2.5 px-3 font-bold">Biometrik</th>
                    {isAdmin && <th className="py-2.5 px-3 font-bold text-right">Aksi</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredStudents.length === 0 ? (
                    <tr>
                      <td colSpan={isAdmin ? 6 : 5} className="py-8 text-center text-slate-500">
                        Belum ada data murid. Silakan tambah manual di formulir samping atau impor dari Excel.
                      </td>
                    </tr>
                  ) : (
                    filteredStudents.map((s) => {
                      const classKey = s.classId || `${s.major}-${s.grade}`;
                      const wali = homeroomMap.get(classKey);
                      const isInactive = s.status === 'NONAKTIF';
                      const sampleCount = s.faceSamples.length || s.biometricSampleCount || 0;
                      return (
                        <tr key={s.id} className={`hover:bg-slate-50 ${isInactive ? 'opacity-60 bg-slate-50' : ''}`}>
                          <td className="py-2.5 px-3 font-mono-num">{s.nis}</td>
                          <td className="py-2.5 px-3">
                            <div className="font-bold text-slate-900">{s.name}</div>
                            {isInactive && (
                              <span className="text-[10px] font-bold text-rose-700">NONAKTIF</span>
                            )}
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="font-semibold">
                              {s.grade} {s.major}
                            </div>
                            {wali && (
                              <div className="text-[11px] text-slate-500 truncate max-w-[140px]">
                                Wali: {wali}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-3 font-mono-num">+{s.parentPhone}</td>
                          <td className="py-2.5 px-3">
                            <span
                              className={`font-bold ${
                                sampleCount > 0 || s.biometricEnrolled
                                  ? 'text-emerald-700'
                                  : 'text-slate-400'
                              }`}
                            >
                              {sampleCount > 0
                                ? `${sampleCount} Sudut`
                                : s.biometricEnrolled
                                  ? 'Terdaftar (Perangkat Lain)'
                                  : 'Belum Rekam'}
                            </span>
                          </td>
                          {isAdmin && (
                            <td className="py-2.5 px-3 text-right whitespace-nowrap space-x-1">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingStudentId(s.id);
                                  setNewStuNis(s.nis);
                                  setNewStuName(s.name);
                                  setNewStuMajor(s.major);
                                  setNewStuGrade(s.grade);
                                  setNewStuPhone(s.parentPhone);
                                  setNewStuParentName(s.parentName || '');
                                }}
                                className="p-1.5 rounded-lg text-sky-600 hover:bg-sky-50 cursor-pointer"
                                title="Perbarui data murid"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              {isInactive ? (
                                <button
                                  type="button"
                                  disabled={dbBusy}
                                  onClick={() =>
                                    void runDbTask(
                                      () => onReactivateStudent(s.id),
                                      `Murid "${s.name}" diaktifkan kembali.`
                                    )
                                  }
                                  className="p-1.5 rounded-lg text-emerald-600 hover:bg-emerald-50 cursor-pointer"
                                  title="Aktifkan kembali murid"
                                >
                                  <RotateCcw className="w-3.5 h-3.5" />
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  disabled={dbBusy}
                                  onClick={() =>
                                    void runDbTask(
                                      () => onDeactivateStudent(s.id),
                                      `Murid "${s.name}" berhasil dinonaktifkan.`
                                    )
                                  }
                                  className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 cursor-pointer"
                                  title="Nonaktifkan murid"
                                >
                                  <Power className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </td>
                          )}
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <form onSubmit={(e) => void handleStudentSubmit(e)} className="lg:col-span-4 card-3d rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-bold text-sm text-slate-900">
                <UserPlus className="w-4 h-4 text-emerald-600" />
                <span>{editingStudentId ? 'Perbarui Data Murid' : 'Tambah Murid Baru'}</span>
              </div>
              {editingStudentId && (
                <button
                  type="button"
                  onClick={resetStudentForm}
                  className="p-1 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
                  title="Batal edit"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
            <input
              type="text"
              value={newStuNis}
              onChange={(e) => setNewStuNis(e.target.value)}
              placeholder="NIS / NISN"
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
              required
            />
            <input
              type="text"
              value={newStuName}
              onChange={(e) => setNewStuName(e.target.value)}
              placeholder="Nama Lengkap Murid"
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
              required
            />
            <div className="grid grid-cols-2 gap-2">
              <select
                value={newStuMajor}
                onChange={(e) => setNewStuMajor(e.target.value as MajorCode)}
                className="px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white"
              >
                {MAJORS.map((m) => (
                  <option key={m.code} value={m.code}>
                    {m.code}
                  </option>
                ))}
              </select>
              <select
                value={newStuGrade}
                onChange={(e) => setNewStuGrade(e.target.value as GradeLevel)}
                className="px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white"
              >
                {GRADES.map((g) => (
                  <option key={g} value={g}>
                    Kelas {g}
                  </option>
                ))}
              </select>
            </div>
            <input
              type="text"
              value={newStuPhone}
              onChange={(e) => setNewStuPhone(e.target.value)}
              placeholder="No. WA Wali Murid (0812...)"
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
              required
            />
            <input
              type="text"
              value={newStuParentName}
              onChange={(e) => setNewStuParentName(e.target.value)}
              placeholder="Nama Wali Murid (opsional)"
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
            />
            <button
              type="submit"
              disabled={dbBusy}
              className="btn-3d-emerald w-full py-2.5 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-60"
            >
              {editingStudentId ? 'Simpan Perubahan Murid' : 'Simpan Data Murid'}
            </button>
          </form>
        </div>
      )}

      {/* TAB 3: TEACHERS MASTER */}
      {subTab === 'teachers' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-8 card-3d rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-base font-bold text-slate-900">Daftar Guru SMK NU 1 SUKODADI</h2>
              <div className="relative w-56">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Cari guru..."
                  className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 text-xs"
                />
              </div>
            </div>

            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-100 text-slate-700 border-b border-slate-200">
                    <th className="py-2.5 px-3 font-bold">NUPTK / Kode</th>
                    <th className="py-2.5 px-3 font-bold">Nama Guru</th>
                    <th className="py-2.5 px-3 font-bold">Mata Pelajaran</th>
                    <th className="py-2.5 px-3 font-bold">Hari & Jam Ke</th>
                    <th className="py-2.5 px-3 font-bold">Biometrik</th>
                    {isAdmin && <th className="py-2.5 px-3 font-bold text-right">Aksi</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredTeachers.length === 0 ? (
                    <tr>
                      <td colSpan={isAdmin ? 6 : 5} className="py-8 text-center text-slate-500">
                        Belum ada data guru. Silakan tambah manual di formulir samping atau impor dari Excel.
                      </td>
                    </tr>
                  ) : (
                    filteredTeachers.map((t) => {
                      const isInactive = t.status === 'NONAKTIF';
                      const sampleCount = t.faceSamples.length || t.biometricSampleCount || 0;
                      return (
                        <tr key={t.id} className={`hover:bg-slate-50 ${isInactive ? 'opacity-60 bg-slate-50' : ''}`}>
                          <td className="py-2.5 px-3 font-mono-num">{t.nuptk}</td>
                          <td className="py-2.5 px-3">
                            <div className="font-bold text-slate-900">{t.name}</div>
                            {isInactive && (
                              <span className="text-[10px] font-bold text-rose-700">NONAKTIF</span>
                            )}
                          </td>
                          <td className="py-2.5 px-3">{t.subject}</td>
                          <td className="py-2.5 px-3">
                            <div className="font-semibold text-slate-800">
                              {t.teachingDays.join(', ')}
                            </div>
                            <div className="text-[11px] font-mono-num text-slate-500">
                              Jam ke: {t.teachingHours.join(', ')}
                            </div>
                          </td>
                          <td className="py-2.5 px-3">
                            <span
                              className={`font-bold ${
                                sampleCount > 0 || t.biometricEnrolled
                                  ? 'text-emerald-700'
                                  : 'text-slate-400'
                              }`}
                            >
                              {sampleCount > 0
                                ? `${sampleCount} Sudut`
                                : t.biometricEnrolled
                                  ? 'Terdaftar (Perangkat Lain)'
                                  : 'Belum Rekam'}
                            </span>
                          </td>
                          {isAdmin && (
                            <td className="py-2.5 px-3 text-right whitespace-nowrap space-x-1">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingTeacherId(t.id);
                                  setNewTchNuptk(t.nuptk);
                                  setNewTchName(t.name);
                                  setNewTchSubject(t.subject);
                                  setNewTchPhone(t.phone || '');
                                }}
                                className="p-1.5 rounded-lg text-sky-600 hover:bg-sky-50 cursor-pointer"
                                title="Perbarui data guru"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              {isInactive ? (
                                <button
                                  type="button"
                                  disabled={dbBusy}
                                  onClick={() =>
                                    void runDbTask(
                                      () => onReactivateTeacher(t.id),
                                      `Guru "${t.name}" diaktifkan kembali.`
                                    )
                                  }
                                  className="p-1.5 rounded-lg text-emerald-600 hover:bg-emerald-50 cursor-pointer"
                                  title="Aktifkan kembali guru"
                                >
                                  <RotateCcw className="w-3.5 h-3.5" />
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  disabled={dbBusy}
                                  onClick={() =>
                                    void runDbTask(
                                      () => onDeactivateTeacher(t.id),
                                      `Guru "${t.name}" berhasil dinonaktifkan.`
                                    )
                                  }
                                  className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 cursor-pointer"
                                  title="Nonaktifkan guru"
                                >
                                  <Power className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </td>
                          )}
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <form onSubmit={(e) => void handleTeacherSubmit(e)} className="lg:col-span-4 card-3d rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-bold text-sm text-slate-900">
                <UserPlus className="w-4 h-4 text-sky-600" />
                <span>{editingTeacherId ? 'Perbarui Data Guru' : 'Tambah Guru Baru'}</span>
              </div>
              {editingTeacherId && (
                <button
                  type="button"
                  onClick={resetTeacherForm}
                  className="p-1 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
                  title="Batal edit"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
            <input
              type="text"
              value={newTchNuptk}
              onChange={(e) => setNewTchNuptk(e.target.value)}
              placeholder="NUPTK / NIP / Kode Guru"
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
              required
            />
            <input
              type="text"
              value={newTchName}
              onChange={(e) => setNewTchName(e.target.value)}
              placeholder="Nama Lengkap & Gelar"
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
              required
            />
            <input
              type="text"
              value={newTchSubject}
              onChange={(e) => setNewTchSubject(e.target.value)}
              placeholder="Mata Pelajaran"
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
              required
            />
            <input
              type="text"
              value={newTchPhone}
              onChange={(e) => setNewTchPhone(e.target.value)}
              placeholder="No. WA Guru (opsional)"
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
            />
            <button
              type="submit"
              disabled={dbBusy}
              className="btn-3d-sapphire w-full py-2.5 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-60"
            >
              {editingTeacherId ? 'Simpan Perubahan Guru' : 'Simpan Data Guru'}
            </button>
          </form>
        </div>
      )}

      {/* TAB 4: WHATSAPP DELIVERY LOGS */}
      {subTab === 'walogs' && (
        <div className="card-3d rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <MessageCircle className="w-5 h-5 text-emerald-600" />
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Log Pengiriman Notifikasi WhatsApp Wali Murid
                </h2>
                <p className="text-xs text-slate-500">
                  Mode Aktif: {data.config.waConfig.mode} · Format otomatis 628...
                </p>
              </div>
            </div>
          </div>

          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-100 text-slate-700 border-b border-slate-200">
                  <th className="py-2.5 px-3 font-bold">Waktu</th>
                  <th className="py-2.5 px-3 font-bold">Murid & Kelas</th>
                  <th className="py-2.5 px-3 font-bold">No. WA Wali</th>
                  <th className="py-2.5 px-3 font-bold">Cuplikan Pesan</th>
                  <th className="py-2.5 px-3 font-bold">Status</th>
                  <th className="py-2.5 px-3 font-bold text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.waLogs.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-500">
                      Belum ada riwayat notifikasi WhatsApp.
                    </td>
                  </tr>
                ) : (
                  data.waLogs.map((log) => (
                    <tr key={log.id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-3 font-mono-num whitespace-nowrap">
                        {log.timestamp}
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-bold text-slate-900">{log.studentName}</div>
                        <div className="text-[11px] text-slate-500">{log.classKey}</div>
                      </td>
                      <td className="py-2.5 px-3 font-mono-num">+{log.parentPhone}</td>
                      <td className="py-2.5 px-3 max-w-xs truncate" title={log.message}>
                        {log.message}
                      </td>
                      <td className="py-2.5 px-3">
                        <span
                          className={`inline-block font-bold px-2 py-0.5 rounded ${
                            log.status === 'Terkirim'
                              ? 'bg-emerald-100 text-emerald-800'
                              : log.status === 'Gagal'
                                ? 'bg-rose-100 text-rose-800'
                                : 'bg-sky-100 text-sky-800'
                          }`}
                        >
                          {log.status}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap">
                        <a
                          href={log.waLink}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={() => onMarkWaSent(log.id)}
                          className="btn-3d-emerald px-3 py-1.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1"
                        >
                          <span>Kirim WA</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
