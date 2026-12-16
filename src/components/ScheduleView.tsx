import React, { useState } from 'react';
import { CalendarClock, CheckCircle2, Clock, Plus, Save, Trash2 } from 'lucide-react';
import { ALL_DAYS, GRADES, MAJORS } from '../data/defaults';
import { AppData, DayOfWeek, PeriodSlot, SchoolConfig, Teacher } from '../types';

interface ScheduleViewProps {
  data: AppData;
  isAdmin: boolean;
  onUpdateConfig: (next: SchoolConfig) => Promise<void> | void;
  onUpdateTeacher: (teacher: Teacher) => Promise<void> | void;
  onRequireAdmin: () => void;
}

export function ScheduleView({
  data,
  isAdmin,
  onUpdateConfig,
  onUpdateTeacher,
  onRequireAdmin,
}: ScheduleViewProps) {
  const [entryLimit, setEntryLimit] = useState(data.config.entryTimeLimit);
  const [exitLimit, setExitLimit] = useState(data.config.exitTimeLimit);
  const [activeDays, setActiveDays] = useState<DayOfWeek[]>(data.config.activeDays);
  const [slots, setSlots] = useState<PeriodSlot[]>(data.config.periodSlots);
  const [savedNotice, setSavedNotice] = useState('');
  const [errorNotice, setErrorNotice] = useState('');
  const [saving, setSaving] = useState(false);

  const activeTeachers = data.teachers.filter((t) => t.status !== 'NONAKTIF');

  // Teacher Schedule Editor
  const [selectedTeacherId, setSelectedTeacherId] = useState<string>(
    activeTeachers[0]?.id ?? ''
  );
  const [newEntryDay, setNewEntryDay] = useState<DayOfWeek>('Senin');
  const [newEntryPeriod, setNewEntryPeriod] = useState<number>(1);
  const [newEntryClass, setNewEntryClass] = useState<string>('AK-X');

  const selectedTeacher = activeTeachers.find((t) => t.id === selectedTeacherId) ?? null;

  const allClassKeys = MAJORS.flatMap((m) =>
    GRADES.map((g) => `${m.code}-${g}`)
  );

  const handleSaveGlobalSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) {
      onRequireAdmin();
      return;
    }
    setSaving(true);
    setErrorNotice('');
    setSavedNotice('');
    try {
      await onUpdateConfig({
        ...data.config,
        entryTimeLimit: entryLimit,
        exitTimeLimit: exitLimit,
        activeDays,
        periodSlots: slots,
      });
      setSavedNotice('Pengaturan batas jam, hari aktif, dan Jam ke-1 s.d. ke-8 berhasil disimpan ke Database GitHub.');
      window.setTimeout(() => setSavedNotice(''), 4000);
    } catch (err) {
      setErrorNotice(err instanceof Error ? err.message : 'Gagal menyimpan pengaturan jadwal.');
    } finally {
      setSaving(false);
    }
  };

  const applyTeacherUpdate = async (updated: Teacher, successMsg: string) => {
    setSaving(true);
    setErrorNotice('');
    try {
      await onUpdateTeacher(updated);
      setSavedNotice(successMsg);
      window.setTimeout(() => setSavedNotice(''), 3000);
    } catch (err) {
      setErrorNotice(err instanceof Error ? err.message : 'Gagal memperbarui jadwal guru.');
    } finally {
      setSaving(false);
    }
  };

  const toggleTeacherDay = (day: DayOfWeek) => {
    if (!selectedTeacher) return;
    if (!isAdmin) {
      onRequireAdmin();
      return;
    }
    const exists = selectedTeacher.teachingDays.includes(day);
    const nextDays = exists
      ? selectedTeacher.teachingDays.filter((d) => d !== day)
      : [...selectedTeacher.teachingDays, day];
    void applyTeacherUpdate(
      { ...selectedTeacher, teachingDays: nextDays },
      `Hari mengajar ${selectedTeacher.name} diperbarui.`
    );
  };

  const toggleTeacherHour = (hr: number) => {
    if (!selectedTeacher) return;
    if (!isAdmin) {
      onRequireAdmin();
      return;
    }
    const exists = selectedTeacher.teachingHours.includes(hr);
    const nextHours = exists
      ? selectedTeacher.teachingHours.filter((h) => h !== hr)
      : [...selectedTeacher.teachingHours, hr].sort((a, b) => a - b);
    void applyTeacherUpdate(
      { ...selectedTeacher, teachingHours: nextHours },
      `Jam mengajar ${selectedTeacher.name} diperbarui.`
    );
  };

  const handleAddTeacherClassEntry = () => {
    if (!selectedTeacher) return;
    if (!isAdmin) {
      onRequireAdmin();
      return;
    }
    const already = selectedTeacher.scheduleEntries.some(
      (se) =>
        se.day === newEntryDay &&
        se.period === newEntryPeriod &&
        se.classKey === newEntryClass
    );
    if (already) return;
    const nextEntries = [
      ...selectedTeacher.scheduleEntries,
      { day: newEntryDay, period: newEntryPeriod, classKey: newEntryClass },
    ];
    const nextDays = selectedTeacher.teachingDays.includes(newEntryDay)
      ? selectedTeacher.teachingDays
      : [...selectedTeacher.teachingDays, newEntryDay];
    const nextHours = selectedTeacher.teachingHours.includes(newEntryPeriod)
      ? selectedTeacher.teachingHours
      : [...selectedTeacher.teachingHours, newEntryPeriod].sort((a, b) => a - b);

    void applyTeacherUpdate(
      {
        ...selectedTeacher,
        teachingDays: nextDays,
        teachingHours: nextHours,
        scheduleEntries: nextEntries,
      },
      `Slot mengajar ${newEntryDay} Jam ke-${newEntryPeriod} (${newEntryClass}) disimpan.`
    );
  };

  const handleRemoveTeacherClassEntry = (idx: number) => {
    if (!selectedTeacher) return;
    if (!isAdmin) {
      onRequireAdmin();
      return;
    }
    const nextEntries = selectedTeacher.scheduleEntries.filter((_, i) => i !== idx);
    void applyTeacherUpdate(
      { ...selectedTeacher, scheduleEntries: nextEntries },
      'Slot jadwal guru diperbarui.'
    );
  };

  return (
    <div className="space-y-5">
      <div className="card-3d rounded-2xl p-5 bg-gradient-to-r from-emerald-700 via-teal-700 to-sky-700 text-white border-emerald-800">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="space-y-1">
            <div className="text-xs font-semibold text-emerald-100">
              {data.config.schoolName} · Pengaturan KBM & Guru
            </div>
            <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-white">
              Jadwal KBM Jam Ke-1 s.d. Ke-8 & Batas Jam Sekolah
            </h1>
            <p className="text-xs sm:text-sm text-white/90">
              Atur batas jam masuk/pulang, hari aktif sekolah, rentang waktu Jam ke-1 s.d. ke-8, dan jadwal mengajar guru.
            </p>
          </div>
          {!isAdmin && (
            <button
              type="button"
              onClick={onRequireAdmin}
              className="btn-3d-amber px-4 py-2 rounded-xl text-xs font-bold shrink-0 cursor-pointer self-start sm:self-center"
            >
              Login Admin untuk Mengubah
            </button>
          )}
        </div>
      </div>

      {saving && (
        <div className="rounded-2xl bg-sky-50 border border-sky-200 px-4 py-3 text-sm font-semibold text-sky-900">
          Menyimpan perubahan ke Database GitHub...
        </div>
      )}

      {savedNotice && (
        <div className="rounded-2xl bg-emerald-50 border border-emerald-200 px-4 py-3 text-sm font-semibold text-emerald-900 flex items-center gap-2">
          <CheckCircle2 className="w-5 h-5 text-emerald-600" />
          <span>{savedNotice}</span>
        </div>
      )}

      {errorNotice && (
        <div className="rounded-2xl bg-rose-50 border border-rose-200 px-4 py-3 text-sm font-semibold text-rose-900">
          {errorNotice}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Batas Jam & Slot Jam 1-8 */}
        <form
          onSubmit={handleSaveGlobalSchedule}
          className="lg:col-span-5 card-3d rounded-2xl p-5 space-y-5"
        >
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center">
              <Clock className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Batas Jam Masuk/Pulang & Slot Jam 1–8
              </h2>
              <p className="text-xs text-slate-500">Digunakan untuk validasi status presensi</p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Jam Batas Masuk
              </label>
              <input
                type="time"
                value={entryLimit}
                onChange={(e) => setEntryLimit(e.target.value)}
                disabled={!isAdmin}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-mono-num bg-white disabled:bg-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Jam Batas Pulang
              </label>
              <input
                type="time"
                value={exitLimit}
                onChange={(e) => setExitLimit(e.target.value)}
                disabled={!isAdmin}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-mono-num bg-white disabled:bg-slate-100"
              />
            </div>
          </div>

          <div>
            <div className="text-xs font-semibold text-slate-700 mb-2">
              Hari Aktif Sekolah
            </div>
            <div className="flex flex-wrap gap-1.5">
              {ALL_DAYS.map((day) => {
                const active = activeDays.includes(day);
                return (
                  <button
                    key={day}
                    type="button"
                    disabled={!isAdmin}
                    onClick={() =>
                      setActiveDays((prev) =>
                        active ? prev.filter((d) => d !== day) : [...prev, day]
                      )
                    }
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold border cursor-pointer disabled:opacity-75 ${
                      active
                        ? 'bg-emerald-600 text-white border-emerald-700'
                        : 'bg-white text-slate-600 border-slate-300'
                    }`}
                  >
                    {day}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            <div className="text-xs font-bold text-slate-800">
              Rentang Waktu Jam Pelajaran (Jam ke-1 s.d. Jam ke-8)
            </div>
            <div className="space-y-2">
              {slots.map((slot, idx) => (
                <div
                  key={slot.period}
                  className="grid grid-cols-12 items-center gap-2 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2"
                >
                  <span className="col-span-4 text-xs font-bold text-slate-800">
                    {slot.label}
                  </span>
                  <input
                    type="time"
                    value={slot.startTime}
                    disabled={!isAdmin}
                    onChange={(e) => {
                      const next = [...slots];
                      next[idx] = { ...slot, startTime: e.target.value };
                      setSlots(next);
                    }}
                    className="col-span-4 px-2 py-1 rounded-lg border border-slate-300 text-xs font-mono-num bg-white"
                  />
                  <input
                    type="time"
                    value={slot.endTime}
                    disabled={!isAdmin}
                    onChange={(e) => {
                      const next = [...slots];
                      next[idx] = { ...slot, endTime: e.target.value };
                      setSlots(next);
                    }}
                    className="col-span-4 px-2 py-1 rounded-lg border border-slate-300 text-xs font-mono-num bg-white"
                  />
                </div>
              ))}
            </div>
          </div>

          {isAdmin && (
            <button
              type="submit"
              className="btn-3d-emerald w-full py-2.5 rounded-xl text-sm font-bold flex items-center justify-center gap-2 cursor-pointer"
            >
              <Save className="w-4 h-4" />
              <span>Simpan Konfigurasi Jam KBM</span>
            </button>
          )}
        </form>

        {/* Right: Teacher Day & Jam 1-8 Restriction Matrix */}
        <div className="lg:col-span-7 card-3d rounded-2xl p-5 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-sky-100 text-sky-700 flex items-center justify-center">
                <CalendarClock className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Pembatasan Hari & Jam Mengajar Guru (Jam 1–8)
                </h2>
                <p className="text-xs text-slate-500">
                  Absensi guru di luar hari atau jam ini akan ditandai sebagai Di Luar Jadwal
                </p>
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Pilih Guru untuk Diatur Jadwalnya
            </label>
            <select
              value={selectedTeacherId}
              onChange={(e) => setSelectedTeacherId(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-semibold bg-white"
            >
              {activeTeachers.length === 0 ? (
                <option value="">Belum ada data guru aktif</option>
              ) : (
                activeTeachers.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} — {t.subject} ({t.teachingDays.length} hari, {t.teachingHours.length} jam)
                  </option>
                ))
              )}
            </select>
          </div>

          {selectedTeacher ? (
            <div className="space-y-5">
              <div>
                <div className="text-xs font-bold text-slate-800 mb-2">
                  1. Hari Aktif Mengajar — {selectedTeacher.name}
                </div>
                <div className="flex flex-wrap gap-2">
                  {ALL_DAYS.map((day) => {
                    const active = selectedTeacher.teachingDays.includes(day);
                    return (
                      <button
                        key={day}
                        type="button"
                        onClick={() => toggleTeacherDay(day)}
                        className={`px-3.5 py-2 rounded-xl text-xs font-bold border cursor-pointer ${
                          active
                            ? 'bg-sky-600 text-white border-sky-700'
                            : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-50'
                        }`}
                      >
                        {day}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="text-xs font-bold text-slate-800 mb-2">
                  2. Slot Jam Mengajar Aktif (Jam ke-1 s.d. Jam ke-8)
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {data.config.periodSlots.map((slot) => {
                    const active = selectedTeacher.teachingHours.includes(slot.period);
                    return (
                      <button
                        key={slot.period}
                        type="button"
                        onClick={() => toggleTeacherHour(slot.period)}
                        className={`p-2.5 rounded-xl text-left border cursor-pointer transition-colors ${
                          active
                            ? 'bg-emerald-600 text-white border-emerald-700'
                            : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                        }`}
                      >
                        <div className="text-xs font-bold">{slot.label}</div>
                        <div
                          className={`text-[11px] font-mono-num ${
                            active ? 'text-emerald-100' : 'text-slate-500'
                          }`}
                        >
                          {slot.startTime}–{slot.endTime}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Detailed Class Mapping */}
              <div className="space-y-3 pt-2 border-t border-slate-200">
                <div className="text-xs font-bold text-slate-800">
                  3. Rincian Jadwal Mengajar Per Kelas (Rombel)
                </div>

                {isAdmin && (
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={newEntryDay}
                      onChange={(e) => setNewEntryDay(e.target.value as DayOfWeek)}
                      className="px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white font-semibold"
                    >
                      {ALL_DAYS.map((d) => (
                        <option key={d} value={d}>
                          {d}
                        </option>
                      ))}
                    </select>
                    <select
                      value={newEntryPeriod}
                      onChange={(e) => setNewEntryPeriod(Number(e.target.value))}
                      className="px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white font-semibold"
                    >
                      {[1, 2, 3, 4, 5, 6, 7, 8].map((p) => (
                        <option key={p} value={p}>
                          Jam ke-{p}
                        </option>
                      ))}
                    </select>
                    <select
                      value={newEntryClass}
                      onChange={(e) => setNewEntryClass(e.target.value)}
                      className="px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white font-semibold"
                    >
                      {allClassKeys.map((ck) => (
                        <option key={ck} value={ck}>
                          {ck}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={handleAddTeacherClassEntry}
                      className="btn-3d-sapphire px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Tambah Slot</span>
                    </button>
                  </div>
                )}

                <div className="overflow-x-auto rounded-xl border border-slate-200">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-100 text-slate-700 border-b border-slate-200">
                        <th className="py-2.5 px-3 font-bold">Hari</th>
                        <th className="py-2.5 px-3 font-bold">Jam Pelajaran</th>
                        <th className="py-2.5 px-3 font-bold">Kelas / Rombel</th>
                        {isAdmin && <th className="py-2.5 px-3 font-bold text-right">Aksi</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {selectedTeacher.scheduleEntries.length === 0 ? (
                        <tr>
                          <td colSpan={4} className="py-4 text-center text-slate-500">
                            Belum ada slot kelas spesifik. Validasi tetap menggunakan Hari & Jam ke-1–8 di atas.
                          </td>
                        </tr>
                      ) : (
                        selectedTeacher.scheduleEntries.map((entry, i) => {
                          const slot = data.config.periodSlots.find(
                            (s) => s.period === entry.period
                          );
                          return (
                            <tr key={`${entry.day}-${entry.period}-${entry.classKey}-${i}`}>
                              <td className="py-2 px-3 font-bold text-slate-800">{entry.day}</td>
                              <td className="py-2 px-3 font-mono-num text-slate-700">
                                Jam ke-{entry.period}{' '}
                                {slot ? `(${slot.startTime}–${slot.endTime})` : ''}
                              </td>
                              <td className="py-2 px-3 font-bold text-emerald-700">
                                {entry.classKey}
                              </td>
                              {isAdmin && (
                                <td className="py-2 px-3 text-right">
                                  <button
                                    type="button"
                                    onClick={() => handleRemoveTeacherClassEntry(i)}
                                    className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 cursor-pointer"
                                    title="Hapus slot"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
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
            </div>
          ) : (
            <p className="text-sm text-slate-500">Belum ada data guru.</p>
          )}
        </div>
      </div>
    </div>
  );
}
