import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CameraOff,
  CheckCircle2,
  Clock,
  ExternalLink,
  KeyRound,
  Loader2,
  Lock,
  MapPin,
  MessageCircle,
  Navigation,
  RefreshCw,
  ScanFace,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Upload,
  UserCheck,
  UserPlus,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { ALL_DAYS, GRADES, MAJORS } from '../data/defaults';
import {
  AppData,
  AttendanceRecord,
  DayOfWeek,
  FaceAngle,
  FaceSample,
  GradeLevel,
  MajorCode,
  PersonType,
  ScanType,
  Student,
  Teacher,
  WhatsAppLog,
} from '../types';
import {
  detectCurrentPeriodSlot,
  evaluateAttendanceStatus,
  evaluateTeacherSchedule,
  getIndonesianDay,
  getNowTimeStr,
  getTodayDateStr,
} from '../utils/attendanceLogic';
import {
  analyzeFaceFrame,
  captureCroppedThumbnail,
  drawFaceOverlay,
  FaceMatchResult,
  FrameQuality,
  matchFaceDescriptor,
  resetFaceTracker,
} from '../utils/faceEngine';
import { dispatchWhatsAppNotification, normalizeWaPhone } from '../utils/whatsapp';
import {
  playCaptureShutterSound,
  playScanErrorSound,
  playScanSuccessSound,
  playScanWarningSound,
  unlockAudioContext,
} from '../utils/sound';
import {
  evaluateLocationGate,
  formatDistance,
  GeoState,
  mapGeolocationError,
  requestCurrentPosition,
} from '../utils/geolocation';
import { LiveClock } from './LiveClock';

interface FaceScannerViewProps {
  data: AppData;
  isAdmin: boolean;
  isAuthenticated?: boolean;
  securityVerified?: boolean;
  onRequireLogin?: () => void;
  onAddAttendance: (record: AttendanceRecord, waLog?: WhatsAppLog) => Promise<void> | void;
  onSaveStudentFace: (student: Student, isNew: boolean) => Promise<void> | void;
  onSaveTeacherFace: (teacher: Teacher, isNew: boolean) => Promise<void> | void;
  onToggleAdminOverride: (val: boolean) => void;
}

const ANGLE_META: Array<{ id: FaceAngle; label: string; hint: string }> = [
  { id: 'front', label: '1. Depan', hint: 'Hadap lurus ke kamera' },
  { id: 'left', label: '2. Sedikit Kiri', hint: 'Toleh 15° ke kiri' },
  { id: 'right', label: '3. Sedikit Kanan', hint: 'Toleh 15° ke kanan' },
];

export function FaceScannerView({
  data,
  isAdmin,
  isAuthenticated = false,
  securityVerified = true,
  onRequireLogin,
  onAddAttendance,
  onSaveStudentFace,
  onSaveTeacherFace,
  onToggleAdminOverride,
}: FaceScannerViewProps) {
  const [mode, setMode] = useState<'scan' | 'register'>('scan');
  const [scanType, setScanType] = useState<ScanType>('Masuk');
  const [targetFilter, setTargetFilter] = useState<'all' | 'student' | 'teacher'>('all');
  const [selectedPeriod, setSelectedPeriod] = useState<number>(() => {
    const slot = detectCurrentPeriodSlot(getNowTimeStr().slice(0, 5), data.config.periodSlots);
    return slot?.period ?? 1;
  });

  // Camera & Frame States
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const overlayRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [uploadedPreviewUrl, setUploadedPreviewUrl] = useState<string | null>(null);
  const uploadedImgRef = useRef<HTMLImageElement | null>(null);

  const [quality, setQuality] = useState<FrameQuality>({
    detected: false,
    box: null,
    brightness: 0,
    sharpness: 0,
    stability: 0,
    livenessPassed: false,
    descriptor: null,
    statusText: 'Nyalakan kamera atau unggah foto uji',
  });
  const [liveMatch, setLiveMatch] = useState<FaceMatchResult | null>(null);
  const [lastLogged, setLastLogged] = useState<{
    record: AttendanceRecord;
    waLog?: WhatsAppLog;
    scheduleWarning?: string;
    thumbnail?: string;
  } | null>(null);
  const [feedbackBanner, setFeedbackBanner] = useState<{
    type: 'success' | 'warning' | 'error';
    text: string;
  } | null>(null);
  const [savingDb, setSavingDb] = useState(false);
  const [autoScanEnabled, setAutoScanEnabled] = useState(true);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const soundEnabledRef = useRef(true);
  const lastAutoScanRef = useRef<{ personId: string; at: number } | null>(null);
  const lastGeoRejectAtRef = useRef<number>(0);
  const lastAuthRejectAtRef = useRef<number>(0);

  // School GPS Geofence States
  const [geoState, setGeoState] = useState<GeoState>({
    reading: null,
    loading: Boolean(data.config.locationConfig.enabled),
    error: null,
  });
  const [enteredSchoolPin, setEnteredSchoolPin] = useState('');

  const handleToggleSound = useCallback(() => {
    setSoundEnabled((prev) => {
      const next = !prev;
      soundEnabledRef.current = next;
      if (next) {
        unlockAudioContext();
      }
      return next;
    });
  }, []);

  // Registration Form States
  const [regPersonType, setRegPersonType] = useState<PersonType>('student');
  const [regMode, setRegMode] = useState<'existing' | 'new'>('existing');
  const [selectedPersonId, setSelectedPersonId] = useState<string>(
    data.students[0]?.id ?? ''
  );

  // Student form fields
  const [stuNis, setStuNis] = useState('');
  const [stuName, setStuName] = useState('');
  const [stuMajor, setStuMajor] = useState<MajorCode>('AK');
  const [stuGrade, setStuGrade] = useState<GradeLevel>('X');
  const [stuParentPhone, setStuParentPhone] = useState('');
  const [stuParentName, setStuParentName] = useState('');

  // Teacher form fields
  const [tchNuptk, setTchNuptk] = useState('');
  const [tchName, setTchName] = useState('');
  const [tchSubject, setTchSubject] = useState('');
  const [tchPhone, setTchPhone] = useState('');
  const [tchDays, setTchDays] = useState<DayOfWeek[]>(['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat']);
  const [tchHours, setTchHours] = useState<number[]>([1, 2, 3, 4]);

  // 3-angle face samples buffer
  const [capturedSamples, setCapturedSamples] = useState<Partial<Record<FaceAngle, FaceSample>>>({});
  const [activeAngle, setActiveAngle] = useState<FaceAngle>('front');

  const activeStudents = useMemo(
    () => data.students.filter((s) => s.status !== 'NONAKTIF'),
    [data.students]
  );
  const activeTeachers = useMemo(
    () => data.teachers.filter((t) => t.status !== 'NONAKTIF'),
    [data.teachers]
  );

  const registeredCount = useMemo(() => {
    const sCount = activeStudents.filter((s) => s.faceSamples.length > 0).length;
    const tCount = activeTeachers.filter((t) => t.faceSamples.length > 0).length;
    return { students: sCount, teachers: tCount, total: sCount + tCount };
  }, [activeStudents, activeTeachers]);

  // Sync selected person defaults when switching type/existing
  useEffect(() => {
    if (regPersonType === 'student') {
      if (!activeStudents.some((s) => s.id === selectedPersonId)) {
        setSelectedPersonId(activeStudents[0]?.id ?? '');
      }
    } else {
      if (!activeTeachers.some((t) => t.id === selectedPersonId)) {
        setSelectedPersonId(activeTeachers[0]?.id ?? '');
      }
    }
  }, [regPersonType, activeStudents, activeTeachers, selectedPersonId]);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
    resetFaceTracker();
  }, []);

  const startCamera = useCallback(async () => {
    unlockAudioContext();
    setCameraError('');
    setUploadedPreviewUrl(null);
    resetFaceTracker();
    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setCameraError('Browser tidak mendukung akses kamera WebRTC. Gunakan opsi Unggah Foto Uji.');
        return;
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setCameraActive(true);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Izin kamera ditolak atau perangkat kamera tidak ditemukan.';
      setCameraError(
        `Kamera tidak aktif (${msg}). Anda tetap dapat menguji scan & rekam wajah menggunakan tombol "Unggah Foto Uji".`
      );
      setCameraActive(false);
    }
  }, []);

  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  const getActiveMediaSource = useCallback(():
    | HTMLVideoElement
    | HTMLImageElement
    | null => {
    if (cameraActive && videoRef.current && videoRef.current.readyState >= 2) {
      return videoRef.current;
    }
    if (uploadedPreviewUrl && uploadedImgRef.current && uploadedImgRef.current.complete) {
      return uploadedImgRef.current;
    }
    return null;
  }, [cameraActive, uploadedPreviewUrl]);

  const locationGate = useMemo(
    () =>
      evaluateLocationGate(
        geoState,
        data.config.locationConfig,
        isAdmin,
        enteredSchoolPin,
        data.config.schoolName
      ),
    [data.config.locationConfig, data.config.schoolName, enteredSchoolPin, geoState, isAdmin]
  );

  const refreshLocation = useCallback(async () => {
    if (!data.config.locationConfig.enabled) return;
    setGeoState((prev) => ({ ...prev, loading: true, error: null }));
    try {
      const reading = await requestCurrentPosition();
      setGeoState({ reading, loading: false, error: null });
    } catch (err) {
      setGeoState((prev) => ({
        ...prev,
        loading: false,
        error: err instanceof Error ? err.message : 'Gagal mengambil posisi GPS.',
      }));
    }
  }, [data.config.locationConfig.enabled]);

  useEffect(() => {
    if (!data.config.locationConfig.enabled) {
      setGeoState({ reading: null, loading: false, error: null });
      return;
    }

    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGeoState({
        reading: null,
        loading: false,
        error: 'Browser atau perangkat tidak mendukung GPS Geolocation.',
      });
      return;
    }

    void refreshLocation();

    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        setGeoState({
          reading: {
            lat: Number(pos.coords.latitude.toFixed(6)),
            lng: Number(pos.coords.longitude.toFixed(6)),
            accuracy: Math.round(pos.coords.accuracy || 0),
            timestamp: pos.timestamp || Date.now(),
          },
          loading: false,
          error: null,
        });
      },
      (err) => {
        setGeoState((prev) => ({
          ...prev,
          loading: false,
          error: mapGeolocationError(err),
        }));
      },
      {
        enableHighAccuracy: true,
        timeout: 15000,
        maximumAge: 10000,
      }
    );

    return () => {
      navigator.geolocation.clearWatch(watchId);
    };
  }, [data.config.locationConfig.enabled, refreshLocation]);

  const recordAttendanceForMatch = useCallback(
    async (match: FaceMatchResult, source: HTMLVideoElement | HTMLImageElement, box: FrameQuality['box']) => {
      if (!match.matched || !match.personId || !match.personType) return;
      if (!isAuthenticated) {
        setFeedbackBanner({
          type: 'error',
          text: 'Silakan login Admin atau Guru terlebih dahulu agar hasil scan presensi tersimpan ke Database GitHub.',
        });
        if (soundEnabledRef.current) playScanErrorSound();
        onRequireLogin?.();
        return;
      }
      if (!locationGate.allowed) {
        setFeedbackBanner({
          type: 'error',
          text: locationGate.message,
        });
        if (soundEnabledRef.current) playScanErrorSound();
        return;
      }

      const today = getTodayDateStr();
      const timeNow = getNowTimeStr();
      const dayName = getIndonesianDay(new Date());
      const thumb = captureCroppedThumbnail(source, box);

      setSavingDb(true);
      try {
        if (match.personType === 'student') {
          const student = activeStudents.find((s) => s.id === match.personId);
          if (!student) return;
          const status = evaluateAttendanceStatus(scanType, timeNow, data.config);
          const classKey = `${student.major}-${student.grade}`;
          const homeroom = data.homerooms.find((h) => h.classKey === classKey);

          const record: AttendanceRecord = {
            id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            personId: student.id,
            personType: 'student',
            personName: student.name,
            identifier: student.nis,
            major: student.major,
            grade: student.grade,
            classKey,
            date: today,
            time: timeNow,
            timestamp: Date.now(),
            scanType,
            status,
            confidence: match.confidence,
            livenessPassed: true,
            periodNumber: scanType === 'Jam Pelajaran' ? selectedPeriod : undefined,
            locationVerified: locationGate.status === 'inside',
            locationDistanceMeters: locationGate.distanceMeters ?? undefined,
            locationAccuracyMeters: locationGate.accuracyMeters ?? undefined,
          };

          const waLog = await dispatchWhatsAppNotification(
            student,
            record,
            homeroom?.waliKelas || '-',
            data.config
          );
          record.waStatus = waLog.status;
          await onAddAttendance(record, waLog);
          setLastLogged({ record, waLog, thumbnail: thumb });
          setFeedbackBanner({
            type: status === 'Terlambat' || status === 'Pulang Awal' ? 'warning' : 'success',
            text: `Presensi Murid ${student.name} (${classKey}) tersimpan ke Database GitHub: ${status}. Notifikasi WA Wali Murid: ${waLog.status}.`,
          });
          if (soundEnabledRef.current) {
            if (status === 'Terlambat' || status === 'Pulang Awal') {
              playScanWarningSound();
            } else {
              playScanSuccessSound();
            }
          }
        } else {
          const teacher = activeTeachers.find((t) => t.id === match.personId);
          if (!teacher) return;
          const status = evaluateAttendanceStatus(scanType, timeNow, data.config);
          const activePeriod =
            scanType === 'Jam Pelajaran'
              ? selectedPeriod
              : detectCurrentPeriodSlot(timeNow.slice(0, 5), data.config.periodSlots)?.period;
          const schedEval = evaluateTeacherSchedule(teacher, dayName, activePeriod, data.config);

          const record: AttendanceRecord = {
            id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            personId: teacher.id,
            personType: 'teacher',
            personName: teacher.name,
            identifier: teacher.nuptk,
            subject: teacher.subject,
            date: today,
            time: timeNow,
            timestamp: Date.now(),
            scanType,
            status,
            confidence: match.confidence,
            livenessPassed: true,
            periodNumber: activePeriod,
            scheduleCompliance: schedEval.compliance,
            notes: schedEval.warningText,
            waStatus: 'Tidak Perlu',
            locationVerified: locationGate.status === 'inside',
            locationDistanceMeters: locationGate.distanceMeters ?? undefined,
            locationAccuracyMeters: locationGate.accuracyMeters ?? undefined,
          };

          await onAddAttendance(record);
          setLastLogged({
            record,
            scheduleWarning: schedEval.warningText,
            thumbnail: thumb,
          });
          setFeedbackBanner({
            type: schedEval.compliant ? 'success' : 'warning',
            text: schedEval.compliant
              ? `Presensi Guru ${teacher.name} tersimpan ke Database GitHub (${status}) — ${schedEval.compliance}.`
              : `Peringatan Jadwal Guru ${teacher.name}: ${schedEval.warningText}. Presensi tetap tersimpan ke Database GitHub.`,
          });
          if (soundEnabledRef.current) {
            if (!schedEval.compliant || status === 'Terlambat' || status === 'Pulang Awal') {
              playScanWarningSound();
            } else {
              playScanSuccessSound();
            }
          }
        }
      } catch (err) {
        if (soundEnabledRef.current) playScanErrorSound();
        setFeedbackBanner({
          type: 'error',
          text:
            err instanceof Error
              ? err.message
              : 'Gagal menyimpan presensi ke Database GitHub. Periksa koneksi internet.',
        });
      } finally {
        setSavingDb(false);
      }
    },
    [
      activeStudents,
      activeTeachers,
      data.config,
      data.homerooms,
      isAuthenticated,
      locationGate,
      onAddAttendance,
      onRequireLogin,
      scanType,
      selectedPeriod,
    ]
  );

  // Periodic Frame Analysis Loop
  useEffect(() => {
    let timerId: number | undefined;
    let cancelled = false;

    const tick = async () => {
      if (cancelled) return;
      const source = getActiveMediaSource();
      if (source) {
        const q = await analyzeFaceFrame(source);
        if (cancelled) return;
        setQuality(q);

        let match: FaceMatchResult | null = null;
        if (mode === 'scan' && q.detected && q.descriptor) {
          match = matchFaceDescriptor(
            q.descriptor,
            activeStudents,
            activeTeachers,
            data.config.faceMatchThreshold,
            targetFilter
          );
          setLiveMatch(match);

          // Auto-commit scan when stable, liveness passes, authenticated, location verified, and cooldown elapsed
          if (
            autoScanEnabled &&
            cameraActive &&
            q.livenessPassed &&
            match.matched &&
            match.personId
          ) {
            const now = Date.now();
            if (!isAuthenticated) {
              if (now - lastAuthRejectAtRef.current > 8000) {
                lastAuthRejectAtRef.current = now;
                setFeedbackBanner({
                  type: 'error',
                  text: 'Silakan login Admin atau Guru terlebih dahulu untuk menyimpan presensi ke Database GitHub.',
                });
              }
            } else if (!locationGate.allowed) {
              if (now - lastGeoRejectAtRef.current > 8000) {
                lastGeoRejectAtRef.current = now;
                setFeedbackBanner({
                  type: 'error',
                  text: locationGate.message,
                });
                if (soundEnabledRef.current) playScanErrorSound();
              }
            } else {
              const prev = lastAutoScanRef.current;
              if (!prev || prev.personId !== match.personId || now - prev.at > 10000) {
                lastAutoScanRef.current = { personId: match.personId, at: now };
                await recordAttendanceForMatch(match, source, q.box);
              }
            }
          }
        } else {
          setLiveMatch(null);
        }

        if (overlayRef.current) {
          drawFaceOverlay(overlayRef.current, q, match);
        }
      }
      timerId = window.setTimeout(tick, cameraActive ? 220 : 600);
    };

    timerId = window.setTimeout(tick, 220);
    return () => {
      cancelled = true;
      if (timerId) window.clearTimeout(timerId);
    };
  }, [
    activeStudents,
    activeTeachers,
    autoScanEnabled,
    cameraActive,
    data.config.faceMatchThreshold,
    getActiveMediaSource,
    isAuthenticated,
    mode,
    locationGate.allowed,
    locationGate.message,
    recordAttendanceForMatch,
    targetFilter,
  ]);

  const handleManualVerifyAndLog = async () => {
    unlockAudioContext();
    if (!isAuthenticated) {
      if (soundEnabledRef.current) playScanErrorSound();
      setFeedbackBanner({
        type: 'error',
        text: 'Silakan login Admin atau Guru terlebih dahulu agar hasil scan presensi tersimpan ke Database GitHub.',
      });
      onRequireLogin?.();
      return;
    }
    if (!locationGate.allowed) {
      if (soundEnabledRef.current) playScanErrorSound();
      setFeedbackBanner({
        type: 'error',
        text: locationGate.message,
      });
      return;
    }
    const source = getActiveMediaSource();
    if (!source) {
      setFeedbackBanner({
        type: 'error',
        text: 'Nyalakan kamera atau unggah foto terlebih dahulu.',
      });
      return;
    }
    const q = await analyzeFaceFrame(source);
    setQuality(q);
    if (!q.detected || !q.descriptor) {
      if (soundEnabledRef.current) playScanErrorSound();
      setFeedbackBanner({
        type: 'error',
        text: 'Wajah tidak terdeteksi di dalam bingkai kamera.',
      });
      return;
    }
    const match = matchFaceDescriptor(
      q.descriptor,
      activeStudents,
      activeTeachers,
      data.config.faceMatchThreshold,
      targetFilter
    );
    setLiveMatch(match);
    if (!match.matched) {
      if (soundEnabledRef.current) playScanErrorSound();
      setFeedbackBanner({
        type: 'warning',
        text: `Wajah belum dikenali (Skor ${match.confidence.toFixed(1)}% < ambang ${data.config.faceMatchThreshold}%). Silakan lakukan Rekam Wajah terlebih dahulu.`,
      });
      return;
    }
    await recordAttendanceForMatch(match, source, q.box);
  };

  const handleUploadTestPhoto = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    stopCamera();
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setUploadedPreviewUrl(reader.result);
        setFeedbackBanner(null);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleCaptureAngle = async (angle: FaceAngle) => {
    unlockAudioContext();
    const source = getActiveMediaSource();
    if (!source) {
      setFeedbackBanner({
        type: 'error',
        text: 'Aktifkan kamera atau unggah foto sebelum merekam sampel wajah.',
      });
      return;
    }
    const q = await analyzeFaceFrame(source);
    setQuality(q);
    if (!q.detected || !q.descriptor) {
      if (soundEnabledRef.current) playScanErrorSound();
      setFeedbackBanner({
        type: 'error',
        text: 'Wajah belum terdeteksi jelas. Pastikan wajah berada di tengah bingkai.',
      });
      return;
    }
    const thumbnail = captureCroppedThumbnail(source, q.box);
    const sample: FaceSample = {
      angle,
      descriptor: q.descriptor,
      thumbnail,
      capturedAt: new Date().toISOString(),
    };
    setCapturedSamples((prev) => ({ ...prev, [angle]: sample }));
    if (soundEnabledRef.current) playCaptureShutterSound();
    // Auto advance to next uncaptured angle
    const nextAngle = ANGLE_META.find((a) => a.id !== angle && !capturedSamples[a.id])?.id;
    if (nextAngle) setActiveAngle(nextAngle);
    setFeedbackBanner({
      type: 'success',
      text: `Sampel sudut "${ANGLE_META.find((a) => a.id === angle)?.label}" berhasil direkam (Ketajaman ${q.sharpness}%).`,
    });
  };

  const handleSaveRegistration = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) {
      setFeedbackBanner({
        type: 'error',
        text: 'Hanya Administrator yang dapat mendaftarkan atau mengubah biometrik murid/guru.',
      });
      onRequireLogin?.();
      return;
    }
    const samples = Object.values(capturedSamples).filter((s): s is FaceSample => Boolean(s));
    if (samples.length === 0) {
      setFeedbackBanner({
        type: 'error',
        text: 'Rekam minimal 1 sampel wajah (disarankan 3 sudut: Depan, Kiri, Kanan).',
      });
      return;
    }

    const today = getTodayDateStr();
    setSavingDb(true);
    try {
      if (regPersonType === 'student') {
        if (regMode === 'existing') {
          const existing = activeStudents.find((s) => s.id === selectedPersonId);
          if (!existing) return;
          await onSaveStudentFace({ ...existing, faceSamples: samples }, false);
          setFeedbackBanner({
            type: 'success',
            text: `Biometrik wajah Murid "${existing.name}" (${samples.length} sudut) tersimpan lokal & metadata dicatat di Database GitHub.`,
          });
        } else {
          if (!stuName.trim() || !stuNis.trim()) {
            setFeedbackBanner({ type: 'error', text: 'NIS dan Nama Murid wajib diisi.' });
            return;
          }
          const newStudent: Student = {
            id: `stu-${Date.now()}`,
            nis: stuNis.trim(),
            name: stuName.trim(),
            major: stuMajor,
            grade: stuGrade,
            parentPhone: normalizeWaPhone(stuParentPhone) || '628000000000',
            parentName: stuParentName.trim() || undefined,
            faceSamples: samples,
            biometricEnrolled: true,
            biometricSampleCount: samples.length,
            status: 'AKTIF',
            createdAt: today,
          };
          await onSaveStudentFace(newStudent, true);
          setStuNis('');
          setStuName('');
          setStuParentPhone('');
          setStuParentName('');
          setFeedbackBanner({
            type: 'success',
            text: `Murid baru "${newStudent.name}" tersimpan ke Database GitHub (biometrik aman di perangkat lokal).`,
          });
        }
      } else {
        if (regMode === 'existing') {
          const existing = activeTeachers.find((t) => t.id === selectedPersonId);
          if (!existing) return;
          await onSaveTeacherFace({ ...existing, faceSamples: samples }, false);
          setFeedbackBanner({
            type: 'success',
            text: `Biometrik wajah Guru "${existing.name}" (${samples.length} sudut) tersimpan lokal & metadata dicatat di Database GitHub.`,
          });
        } else {
          if (!tchName.trim() || !tchNuptk.trim()) {
            setFeedbackBanner({ type: 'error', text: 'NUPTK/Kode Guru dan Nama Guru wajib diisi.' });
            return;
          }
          const newTeacher: Teacher = {
            id: `tch-${Date.now()}`,
            nuptk: tchNuptk.trim(),
            name: tchName.trim(),
            subject: tchSubject.trim() || 'Mata Pelajaran Kejuruan',
            phone: normalizeWaPhone(tchPhone) || undefined,
            teachingDays: tchDays,
            teachingHours: tchHours,
            scheduleEntries: [],
            faceSamples: samples,
            biometricEnrolled: true,
            biometricSampleCount: samples.length,
            status: 'AKTIF',
            createdAt: today,
          };
          await onSaveTeacherFace(newTeacher, true);
          setTchNuptk('');
          setTchName('');
          setTchSubject('');
          setTchPhone('');
          setFeedbackBanner({
            type: 'success',
            text: `Guru baru "${newTeacher.name}" tersimpan ke Database GitHub (biometrik aman di perangkat lokal).`,
          });
        }
      }
      setCapturedSamples({});
      setActiveAngle('front');
    } catch (err) {
      setFeedbackBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menyimpan data biometrik.',
      });
    } finally {
      setSavingDb(false);
    }
  };

  const todayLogs = useMemo(() => {
    const today = getTodayDateStr();
    return data.attendance
      .filter((a) => a.date === today)
      .sort((a, b) => b.timestamp - a.timestamp)
      .slice(0, 8);
  }, [data.attendance]);

  const currentSlot = detectCurrentPeriodSlot(
    getNowTimeStr().slice(0, 5),
    data.config.periodSlots
  );

  return (
    <div className="space-y-5">
      {/* Kop Utama Terminal Scan (Kontras Tinggi & Sederhana) */}
      <div className="card-3d rounded-2xl p-5 bg-gradient-to-r from-emerald-700 via-teal-700 to-sky-700 text-white border-emerald-800">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1">
            <div className="text-xs font-semibold text-emerald-100">
              {data.config.schoolName} · Kepala Sekolah: {data.config.principalName}
            </div>
            <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-white">
              Terminal Scan & Rekam Wajah Biometrik
            </h1>
            <p className="text-xs sm:text-sm text-white/90 max-w-2xl">
              Presensi wajah real-time Guru & Murid, validasi Jam ke-1 s.d. ke-8, dan notifikasi WhatsApp Wali Murid.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <LiveClock variant="hero" />
            <div className="bg-slate-950/25 border border-white/25 rounded-xl px-3.5 py-2">
              <div className="text-[11px] text-emerald-100">Wajah Terdaftar</div>
              <div className="text-sm sm:text-base font-bold font-mono-num text-white">
                {registeredCount.students} Murid · {registeredCount.teachers} Guru
              </div>
            </div>
            <div className="bg-slate-950/25 border border-white/25 rounded-xl px-3.5 py-2">
              <div className="text-[11px] text-emerald-100">Batas Masuk / Pulang</div>
              <div className="text-sm sm:text-base font-bold font-mono-num text-white">
                {data.config.entryTimeLimit} / {data.config.exitTimeLimit}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Mode Switcher & Scan Parameters */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="inline-flex p-1.5 rounded-2xl bg-slate-200/80 border border-slate-300">
          <button
            type="button"
            onClick={() => setMode('scan')}
            className={`px-4 py-2 rounded-xl text-sm font-bold flex items-center gap-2 transition-all whitespace-nowrap cursor-pointer ${
              mode === 'scan'
                ? 'bg-white text-emerald-700 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <ScanFace className="w-4 h-4" />
            <span>Scan Wajah Detail</span>
          </button>
          <button
            type="button"
            onClick={() => setMode('register')}
            className={`px-4 py-2 rounded-xl text-sm font-bold flex items-center gap-2 transition-all whitespace-nowrap cursor-pointer ${
              mode === 'register'
                ? 'bg-white text-sky-700 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <UserPlus className="w-4 h-4" />
            <span>Rekam Wajah (Registrasi)</span>
          </button>
        </div>

        {mode === 'scan' && (
          <div className="flex flex-wrap items-center gap-2.5">
            <select
              aria-label="Jenis Absensi"
              value={scanType}
              onChange={(e) => setScanType(e.target.value as ScanType)}
              className="px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-800"
            >
              <option value="Masuk">Absen Masuk</option>
              <option value="Pulang">Absen Pulang</option>
              <option value="Jam Pelajaran">Absen Jam Pelajaran</option>
            </select>

            {scanType === 'Jam Pelajaran' && (
              <select
                aria-label="Pilih Jam Pelajaran"
                value={selectedPeriod}
                onChange={(e) => setSelectedPeriod(Number(e.target.value))}
                className="px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-800"
              >
                {data.config.periodSlots.map((slot) => (
                  <option key={slot.period} value={slot.period}>
                    {slot.label} ({slot.startTime}–{slot.endTime})
                  </option>
                ))}
              </select>
            )}

            <select
              aria-label="Filter Peran Scan"
              value={targetFilter}
              onChange={(e) => setTargetFilter(e.target.value as 'all' | 'student' | 'teacher')}
              className="px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-800"
            >
              <option value="all">Murid & Guru</option>
              <option value="student">Khusus Murid</option>
              <option value="teacher">Khusus Guru</option>
            </select>

            {isAdmin && (
              <label className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-amber-50 border border-amber-200 text-xs font-semibold text-amber-900 cursor-pointer">
                <input
                  type="checkbox"
                  checked={data.config.adminOverrideSchedule}
                  onChange={(e) => onToggleAdminOverride(e.target.checked)}
                  className="accent-amber-600 w-4 h-4"
                />
                <span>Override Jadwal Guru</span>
              </label>
            )}
          </div>
        )}
      </div>

      {/* Status Pembatas Lokasi Sekolah (Geofencing GPS) */}
      {mode === 'scan' && data.config.locationConfig.enabled && (
        <div
          className={`rounded-2xl px-4 py-3.5 border flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 ${
            locationGate.status === 'inside'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
              : locationGate.status === 'admin_bypass'
                ? 'bg-sky-50 border-sky-200 text-sky-950'
                : locationGate.status === 'waiting' || locationGate.status === 'pin_required'
                  ? 'bg-amber-50 border-amber-200 text-amber-950'
                  : 'bg-rose-50 border-rose-200 text-rose-950'
          }`}
        >
          <div className="flex items-start gap-3">
            <div
              className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                locationGate.status === 'inside'
                  ? 'bg-emerald-600 text-white'
                  : locationGate.status === 'admin_bypass'
                    ? 'bg-sky-600 text-white'
                    : locationGate.status === 'waiting' || locationGate.status === 'pin_required'
                      ? 'bg-amber-500 text-white'
                      : 'bg-rose-600 text-white'
              }`}
            >
              {locationGate.status === 'inside' ? (
                <ShieldCheck className="w-5 h-5" />
              ) : locationGate.status === 'admin_bypass' ? (
                <Navigation className="w-5 h-5" />
              ) : locationGate.status === 'pin_required' ? (
                <KeyRound className="w-5 h-5" />
              ) : (
                <MapPin className="w-5 h-5" />
              )}
            </div>
            <div className="space-y-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs sm:text-sm font-extrabold">{locationGate.title}</span>
                {locationGate.distanceMeters !== null && (
                  <span className="text-[11px] font-bold font-mono-num px-2 py-0.5 rounded-md bg-white/80 border border-current/15">
                    Jarak: {formatDistance(locationGate.distanceMeters)} / Batas{' '}
                    {data.config.locationConfig.radiusMeters} m
                  </span>
                )}
                {locationGate.accuracyMeters !== null && (
                  <span className="text-[11px] font-mono-num opacity-80">
                    Akurasi GPS ±{locationGate.accuracyMeters} m
                  </span>
                )}
              </div>
              <p className="text-xs opacity-90">{locationGate.message}</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {data.config.locationConfig.requireSchoolPin && (
              <div className="flex items-center gap-1.5 bg-white border border-slate-300 rounded-xl px-2.5 py-1.5">
                <KeyRound className="w-3.5 h-3.5 text-slate-500" />
                <input
                  type="password"
                  value={enteredSchoolPin}
                  onChange={(e) => setEnteredSchoolPin(e.target.value)}
                  placeholder="PIN Sekolah"
                  aria-label="PIN Terminal Sekolah"
                  className="w-24 text-xs font-mono-num focus:outline-none text-slate-900"
                />
              </div>
            )}

            <button
              type="button"
              onClick={() => void refreshLocation()}
              disabled={geoState.loading}
              className="btn-3d-neutral px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${geoState.loading ? 'animate-spin' : ''}`} />
              <span>{geoState.loading ? 'Mencari GPS...' : 'Perbarui Lokasi GPS'}</span>
            </button>
          </div>
        </div>
      )}

      {!isAuthenticated && (
        <div className="rounded-2xl px-4 py-3 border bg-amber-50 border-amber-200 text-amber-950 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2">
            <Lock className="w-4 h-4 text-amber-700 shrink-0" />
            <span>
              Sesi database belum login. Login akun Admin atau Guru agar hasil scan presensi tersimpan otomatis ke Database GitHub.
            </span>
          </div>
          {onRequireLogin && (
            <button
              type="button"
              onClick={onRequireLogin}
              className="btn-3d-emerald px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer"
            >
              Login Sekarang
            </button>
          )}
        </div>
      )}

      {isAuthenticated && !securityVerified && (
        <div className="rounded-2xl px-4 py-2.5 border bg-sky-50 border-sky-200 text-sky-900 text-xs flex items-center gap-2">
          <ShieldAlert className="w-4 h-4 text-sky-600 shrink-0" />
          <span>
            Keamanan backend Database GitHub 7 tabel JSON belum ditandai terverifikasi di Panel Admin.
            Pastikan uji keamanan dijalankan sebelum memakai data siswa asli.
          </span>
        </div>
      )}

      {feedbackBanner && (
        <div
          className={`rounded-2xl px-4 py-3.5 border flex items-center justify-between gap-3 text-sm font-medium ${
            feedbackBanner.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : feedbackBanner.type === 'warning'
                ? 'bg-amber-50 border-amber-200 text-amber-900'
                : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          <div className="flex items-center gap-2.5">
            {feedbackBanner.type === 'success' ? (
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
            ) : (
              <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0" />
            )}
            <span>{feedbackBanner.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedbackBanner(null)}
            className="text-xs font-bold underline shrink-0 cursor-pointer"
          >
            Tutup
          </button>
        </div>
      )}

      {/* Main 12-Col Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* LEFT: Camera Viewport + Biometric Telemetry */}
        <div className="lg:col-span-7 card-3d rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                {mode === 'scan' ? 'Kamera Deteksi & Verifikasi Wajah' : 'Kamera Pengambilan Sampel 3 Sudut'}
              </h2>
              <p className="text-xs text-slate-500">
                {currentSlot
                  ? `Saat ini: ${currentSlot.label} (${currentSlot.startTime}–${currentSlot.endTime})`
                  : 'Di luar rentang jam pelajaran ke-1 s.d. ke-8'}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {!cameraActive ? (
                <button
                  type="button"
                  onClick={startCamera}
                  className="btn-3d-emerald px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <Camera className="w-4 h-4" />
                  <span>Nyalakan Kamera</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={stopCamera}
                  className="btn-3d-neutral px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer text-rose-700"
                >
                  <CameraOff className="w-4 h-4" />
                  <span>Matikan</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="btn-3d-sapphire px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Upload className="w-4 h-4" />
                <span>Unggah Foto Uji</span>
              </button>
              <button
                type="button"
                onClick={handleToggleSound}
                title={soundEnabled ? 'Matikan bunyi hasil scan' : 'Aktifkan bunyi hasil scan'}
                className={`px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 border cursor-pointer transition-colors ${
                  soundEnabled
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800 hover:bg-emerald-100'
                    : 'bg-slate-100 border-slate-300 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
                <span>{soundEnabled ? 'Bunyi Aktif' : 'Bunyi Mati'}</span>
              </button>

              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleUploadTestPhoto}
                className="hidden"
              />
            </div>
          </div>

          {cameraError && (
            <div className="rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs text-amber-900">
              {cameraError}
            </div>
          )}

          {/* Camera Feed Box */}
          <div className="relative w-full aspect-[4/3] rounded-2xl overflow-hidden bg-slate-900 border border-slate-800 flex items-center justify-center">
            <video
              ref={videoRef}
              playsInline
              muted
              className={`w-full h-full object-cover ${cameraActive ? 'block' : 'hidden'}`}
            />
            {uploadedPreviewUrl && !cameraActive && (
              <img
                ref={uploadedImgRef}
                src={uploadedPreviewUrl}
                alt="Foto uji wajah"
                className="w-full h-full object-contain bg-slate-950"
              />
            )}
            {!cameraActive && !uploadedPreviewUrl && (
              <div className="text-center px-6 py-10 space-y-3">
                <div className="w-16 h-16 mx-auto rounded-2xl bg-slate-800 border border-slate-700 flex items-center justify-center text-emerald-400">
                  <ScanFace className="w-9 h-9" />
                </div>
                <div className="text-slate-200 font-semibold text-sm">
                  Kamera belum diaktifkan
                </div>
                <p className="text-xs text-slate-400 max-w-sm mx-auto">
                  Klik "Nyalakan Kamera" untuk presensi langsung atau gunakan "Unggah Foto Uji" untuk menguji deteksi pada perangkat tanpa webcam.
                </p>
              </div>
            )}

            <canvas
              ref={overlayRef}
              width={640}
              height={480}
              className="absolute inset-0 w-full h-full pointer-events-none"
            />
          </div>

          {/* Quality Telemetry Meters */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
              <div className="text-[11px] font-medium text-slate-500">Pencahayaan</div>
              <div className="text-base font-bold font-mono-num text-slate-900 mt-0.5">
                {quality.brightness}%
              </div>
              <div className="w-full h-1.5 bg-slate-200 rounded-full mt-1.5 overflow-hidden">
                <div
                  className="h-full bg-amber-500 rounded-full transition-all"
                  style={{ width: `${quality.brightness}%` }}
                />
              </div>
            </div>

            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
              <div className="text-[11px] font-medium text-slate-500">Ketajaman</div>
              <div className="text-base font-bold font-mono-num text-slate-900 mt-0.5">
                {quality.sharpness}%
              </div>
              <div className="w-full h-1.5 bg-slate-200 rounded-full mt-1.5 overflow-hidden">
                <div
                  className="h-full bg-sky-500 rounded-full transition-all"
                  style={{ width: `${quality.sharpness}%` }}
                />
              </div>
            </div>

            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
              <div className="text-[11px] font-medium text-slate-500">Liveness / Stabil</div>
              <div className="text-base font-bold font-mono-num text-slate-900 mt-0.5">
                {quality.stability}% {quality.livenessPassed ? '· Valid' : ''}
              </div>
              <div className="w-full h-1.5 bg-slate-200 rounded-full mt-1.5 overflow-hidden">
                <div
                  className="h-full bg-emerald-500 rounded-full transition-all"
                  style={{ width: `${quality.stability}%` }}
                />
              </div>
            </div>

            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
              <div className="text-[11px] font-medium text-slate-500">Skor Kecocokan</div>
              <div className="text-base font-bold font-mono-num text-slate-900 mt-0.5">
                {liveMatch ? `${liveMatch.confidence.toFixed(1)}%` : '0.0%'}
              </div>
              <div className="w-full h-1.5 bg-slate-200 rounded-full mt-1.5 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all ${
                    liveMatch?.matched ? 'bg-emerald-600' : 'bg-rose-500'
                  }`}
                  style={{ width: `${liveMatch?.confidence ?? 0}%` }}
                />
              </div>
            </div>
          </div>

          {/* Action Controls below Camera */}
          {mode === 'scan' ? (
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex items-center gap-3">
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoScanEnabled}
                    onChange={(e) => setAutoScanEnabled(e.target.checked)}
                    className="accent-emerald-600 w-4 h-4"
                  />
                  <span>Auto-Absen saat Wajah Cocok</span>
                </label>
                <span className="text-xs text-slate-500">{quality.statusText}</span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {quality.detected && liveMatch && !liveMatch.matched && (
                  <button
                    type="button"
                    onClick={() => setMode('register')}
                    className="btn-3d-amber px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    <UserPlus className="w-4 h-4" />
                    <span>Belum Terdaftar? Rekam Wajah</span>
                  </button>
                )}

                <button
                  type="button"
                  disabled={savingDb}
                  onClick={() => void handleManualVerifyAndLog()}
                  className={`px-5 py-2.5 rounded-xl text-sm font-bold flex items-center gap-2 cursor-pointer disabled:opacity-60 ${
                    locationGate.allowed ? 'btn-3d-emerald' : 'btn-3d-amber'
                  }`}
                >
                  {savingDb ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : locationGate.allowed ? (
                    <UserCheck className="w-4 h-4" />
                  ) : (
                    <Lock className="w-4 h-4" />
                  )}
                  <span>
                    {savingDb
                      ? 'Menyimpan ke GitHub...'
                      : locationGate.allowed
                        ? 'Verifikasi & Catat Presensi'
                        : 'Presensi Terkunci (Cek Lokasi)'}
                  </span>
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <span className="text-xs font-medium text-slate-600">{quality.statusText}</span>
              <div className="flex flex-wrap items-center gap-2">
                {ANGLE_META.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => handleCaptureAngle(a.id)}
                    className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
                      capturedSamples[a.id]
                        ? 'bg-emerald-50 border border-emerald-300 text-emerald-800'
                        : activeAngle === a.id
                          ? 'btn-3d-sapphire'
                          : 'btn-3d-neutral'
                    }`}
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>{capturedSamples[a.id] ? `Ulang ${a.label}` : `Rekam ${a.label}`}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* RIGHT: Verification Result / Registration Form */}
        <div className="lg:col-span-5 space-y-6">
          {mode === 'scan' ? (
            <>
              {/* Last Verification Detail Card */}
              <div className="card-3d rounded-2xl p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-bold text-slate-900">Detail Hasil Scan Terakhir</h2>
                  <span className="text-xs font-medium text-slate-500">
                    Ambang ≥ {data.config.faceMatchThreshold}%
                  </span>
                </div>

                {lastLogged ? (
                  <div className="space-y-4">
                    <div className="flex items-start gap-4">
                      {lastLogged.thumbnail ? (
                        <img
                          src={lastLogged.thumbnail}
                          alt={lastLogged.record.personName}
                          className="w-16 h-16 rounded-2xl object-cover border border-slate-200 shrink-0"
                        />
                      ) : (
                        <div className="w-16 h-16 rounded-2xl bg-emerald-100 text-emerald-700 flex items-center justify-center font-bold text-xl shrink-0">
                          {lastLogged.record.personName.slice(0, 1)}
                        </div>
                      )}
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="font-bold text-slate-900 text-base truncate">
                          {lastLogged.record.personName}
                        </div>
                        <div className="text-xs text-slate-500 font-mono-num">
                          {lastLogged.record.personType === 'student' ? 'NIS' : 'NUPTK'}:{' '}
                          {lastLogged.record.identifier} ·{' '}
                          {lastLogged.record.classKey || lastLogged.record.subject}
                        </div>
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <span
                            className={`text-xs font-bold px-2.5 py-0.5 rounded-lg ${
                              lastLogged.record.status === 'Tepat Waktu' ||
                              lastLogged.record.status === 'Pulang Sesuai Batas'
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-amber-100 text-amber-800'
                            }`}
                          >
                            {lastLogged.record.status}
                          </span>
                          {lastLogged.record.locationDistanceMeters !== undefined && (
                            <span className="text-xs font-bold px-2 py-0.5 rounded-lg bg-sky-50 text-sky-800 border border-sky-200 font-mono-num">
                              {lastLogged.record.locationVerified ? 'Area Sekolah · ' : 'Jarak '}
                              {formatDistance(lastLogged.record.locationDistanceMeters)}
                            </span>
                          )}
                          <span className="text-xs font-mono-num text-slate-600">
                            {lastLogged.record.scanType} · {lastLogged.record.time} WIB · Skor{' '}
                            {lastLogged.record.confidence.toFixed(1)}%
                          </span>
                        </div>
                      </div>
                    </div>

                    {lastLogged.scheduleWarning && (
                      <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 flex items-start gap-2.5 text-xs text-amber-900">
                        <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                        <div>
                          <div className="font-bold">
                            Status Jadwal: {lastLogged.record.scheduleCompliance}
                          </div>
                          <div>{lastLogged.scheduleWarning}</div>
                        </div>
                      </div>
                    )}

                    {lastLogged.waLog && (
                      <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3.5 space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 text-xs font-bold text-emerald-900">
                            <MessageCircle className="w-4 h-4 text-emerald-600" />
                            <span>Notifikasi WA Wali Murid</span>
                          </div>
                          <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-white border border-emerald-200 text-emerald-800">
                            {lastLogged.waLog.status}
                          </span>
                        </div>
                        <div className="text-xs text-emerald-950 bg-white/80 rounded-lg p-2.5 border border-emerald-100 whitespace-pre-line">
                          {lastLogged.waLog.message}
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-mono-num text-emerald-800">
                            Tujuan: +{lastLogged.waLog.parentPhone}
                          </span>
                          <a
                            href={lastLogged.waLog.waLink}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="btn-3d-emerald px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5"
                          >
                            <span>Kirim WhatsApp</span>
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="rounded-xl bg-slate-50 border border-slate-200 p-5 text-center space-y-1.5">
                    <Clock className="w-7 h-7 text-slate-400 mx-auto" />
                    <div className="text-sm font-semibold text-slate-700">
                      Menunggu verifikasi wajah pertama
                    </div>
                    <p className="text-xs text-slate-500">
                      Pastikan Guru atau Murid sudah melakukan Rekam Wajah pada tab "Rekam Wajah (Registrasi)".
                    </p>
                  </div>
                )}
              </div>

              {/* Today's Live Log */}
              <div className="card-3d rounded-2xl p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-slate-900">Log Presensi Hari Ini</h3>
                  <span className="text-xs font-mono-num text-slate-500">
                    {todayLogs.length} entri terbaru
                  </span>
                </div>

                {todayLogs.length === 0 ? (
                  <p className="text-xs text-slate-500 py-4 text-center">
                    Belum ada presensi hari ini.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto pr-1">
                    {todayLogs.map((rec) => (
                      <div key={rec.id} className="py-2.5 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-slate-900 truncate">
                            {rec.personName}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {rec.personType === 'teacher' ? 'Guru' : rec.classKey} · {rec.scanType}
                            {rec.scheduleCompliance && rec.scheduleCompliance !== 'Sesuai Jadwal'
                              ? ` · ${rec.scheduleCompliance}`
                              : ''}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="text-xs font-mono-num font-bold text-slate-800">
                            {rec.time}
                          </div>
                          <div
                            className={`text-[11px] font-semibold ${
                              rec.status === 'Tepat Waktu' || rec.status === 'Pulang Sesuai Batas'
                                ? 'text-emerald-700'
                                : 'text-amber-700'
                            }`}
                          >
                            {rec.status}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          ) : (
            /* REGISTRATION FORM */
            <form onSubmit={handleSaveRegistration} className="card-3d rounded-2xl p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-bold text-slate-900">
                  Formulir Rekam Wajah Biometrik
                </h2>
                <button
                  type="button"
                  onClick={() => setCapturedSamples({})}
                  className="text-xs font-semibold text-slate-600 hover:text-slate-900 inline-flex items-center gap-1 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Reset Sampel</span>
                </button>
              </div>

              {/* Role & Mode Selector */}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setRegPersonType('student')}
                  className={`py-2 px-3 rounded-xl text-xs font-bold border cursor-pointer ${
                    regPersonType === 'student'
                      ? 'bg-emerald-50 border-emerald-400 text-emerald-800'
                      : 'bg-white border-slate-200 text-slate-600'
                  }`}
                >
                  Murid
                </button>
                <button
                  type="button"
                  onClick={() => setRegPersonType('teacher')}
                  className={`py-2 px-3 rounded-xl text-xs font-bold border cursor-pointer ${
                    regPersonType === 'teacher'
                      ? 'bg-sky-50 border-sky-400 text-sky-800'
                      : 'bg-white border-slate-200 text-slate-600'
                  }`}
                >
                  Guru
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setRegMode('existing')}
                  className={`py-1.5 px-3 rounded-lg text-xs font-semibold cursor-pointer ${
                    regMode === 'existing'
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  Pilih Data Terdaftar
                </button>
                <button
                  type="button"
                  onClick={() => setRegMode('new')}
                  className={`py-1.5 px-3 rounded-lg text-xs font-semibold cursor-pointer ${
                    regMode === 'new'
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  + Tambah Baru
                </button>
              </div>

              {regMode === 'existing' ? (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Pilih {regPersonType === 'student' ? 'Murid' : 'Guru'}
                  </label>
                  <select
                    value={selectedPersonId}
                    onChange={(e) => setSelectedPersonId(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm bg-white"
                  >
                    {regPersonType === 'student' ? (
                      activeStudents.length === 0 ? (
                        <option value="">Belum ada data murid — pilih "+ Tambah Baru"</option>
                      ) : (
                        activeStudents.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name} — {s.grade} {s.major} ({s.nis}){' '}
                            {s.faceSamples.length > 0 ? '[Sudah Rekam]' : '[Belum]'}
                          </option>
                        ))
                      )
                    ) : activeTeachers.length === 0 ? (
                      <option value="">Belum ada data guru — pilih "+ Tambah Baru"</option>
                    ) : (
                      activeTeachers.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name} — {t.subject}{' '}
                          {t.faceSamples.length > 0 ? '[Sudah Rekam]' : '[Belum]'}
                        </option>
                      ))
                    )}
                  </select>
                </div>
              ) : regPersonType === 'student' ? (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        NIS / NISN
                      </label>
                      <input
                        type="text"
                        value={stuNis}
                        onChange={(e) => setStuNis(e.target.value)}
                        placeholder="20261050"
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                        required
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Nama Murid
                      </label>
                      <input
                        type="text"
                        value={stuName}
                        onChange={(e) => setStuName(e.target.value)}
                        placeholder="Nama lengkap"
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                        required
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Konsentrasi Keahlian
                      </label>
                      <select
                        value={stuMajor}
                        onChange={(e) => setStuMajor(e.target.value as MajorCode)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
                      >
                        {MAJORS.map((m) => (
                          <option key={m.code} value={m.code}>
                            {m.code} — {m.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Kelas
                      </label>
                      <select
                        value={stuGrade}
                        onChange={(e) => setStuGrade(e.target.value as GradeLevel)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
                      >
                        {GRADES.map((g) => (
                          <option key={g} value={g}>
                            Kelas {g}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        No. WA Wali Murid
                      </label>
                      <input
                        type="text"
                        value={stuParentPhone}
                        onChange={(e) => setStuParentPhone(e.target.value)}
                        placeholder="08123456789"
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                        required
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Nama Wali (Opsional)
                      </label>
                      <input
                        type="text"
                        value={stuParentName}
                        onChange={(e) => setStuParentName(e.target.value)}
                        placeholder="Bpk/Ibu..."
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                      />
                    </div>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        NUPTK / NIP / Kode
                      </label>
                      <input
                        type="text"
                        value={tchNuptk}
                        onChange={(e) => setTchNuptk(e.target.value)}
                        placeholder="Kode guru"
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                        required
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Nama Guru
                      </label>
                      <input
                        type="text"
                        value={tchName}
                        onChange={(e) => setTchName(e.target.value)}
                        placeholder="Nama & gelar"
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                        required
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Mata Pelajaran
                      </label>
                      <input
                        type="text"
                        value={tchSubject}
                        onChange={(e) => setTchSubject(e.target.value)}
                        placeholder="Contoh: Produktif TSM"
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                        required
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        No. WA Guru
                      </label>
                      <input
                        type="text"
                        value={tchPhone}
                        onChange={(e) => setTchPhone(e.target.value)}
                        placeholder="0812..."
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                      />
                    </div>
                  </div>

                  <div>
                    <div className="text-xs font-semibold text-slate-700 mb-1">
                      Hari Aktif Mengajar
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {ALL_DAYS.map((day) => {
                        const checked = tchDays.includes(day);
                        return (
                          <button
                            key={day}
                            type="button"
                            onClick={() =>
                              setTchDays((prev) =>
                                checked ? prev.filter((d) => d !== day) : [...prev, day]
                              )
                            }
                            className={`px-2.5 py-1 rounded-lg text-xs font-semibold border cursor-pointer ${
                              checked
                                ? 'bg-sky-600 text-white border-sky-700'
                                : 'bg-white text-slate-600 border-slate-300'
                            }`}
                          >
                            {day}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <div className="text-xs font-semibold text-slate-700 mb-1">
                      Jam Mengajar (Jam ke-1 s.d. ke-8)
                    </div>
                    <div className="grid grid-cols-4 gap-1.5">
                      {[1, 2, 3, 4, 5, 6, 7, 8].map((hr) => {
                        const checked = tchHours.includes(hr);
                        return (
                          <button
                            key={hr}
                            type="button"
                            onClick={() =>
                              setTchHours((prev) =>
                                checked
                                  ? prev.filter((h) => h !== hr)
                                  : [...prev, hr].sort((a, b) => a - b)
                              )
                            }
                            className={`py-1.5 rounded-lg text-xs font-bold border cursor-pointer ${
                              checked
                                ? 'bg-emerald-600 text-white border-emerald-700'
                                : 'bg-white text-slate-600 border-slate-300'
                            }`}
                          >
                            Jam {hr}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              {/* 3-Angle Thumbnail Preview */}
              <div className="space-y-2">
                <div className="text-xs font-semibold text-slate-700">
                  Sampel Sudut Wajah ({Object.values(capturedSamples).filter(Boolean).length}/3)
                </div>
                <div className="grid grid-cols-3 gap-2.5">
                  {ANGLE_META.map((a) => {
                    const sample = capturedSamples[a.id];
                    return (
                      <div
                        key={a.id}
                        className={`rounded-xl border p-2 text-center space-y-1.5 ${
                          sample
                            ? 'border-emerald-300 bg-emerald-50/50'
                            : 'border-slate-200 bg-slate-50'
                        }`}
                      >
                        {sample?.thumbnail ? (
                          <img
                            src={sample.thumbnail}
                            alt={a.label}
                            className="w-full aspect-square rounded-lg object-cover border border-emerald-200"
                          />
                        ) : (
                          <div className="w-full aspect-square rounded-lg bg-slate-200/70 flex items-center justify-center text-slate-400">
                            <Camera className="w-5 h-5" />
                          </div>
                        )}
                        <div className="text-[11px] font-bold text-slate-800">{a.label}</div>
                        <div className="text-[10px] text-slate-500">{a.hint}</div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <button
                type="submit"
                disabled={savingDb}
                className="btn-3d-sapphire w-full py-3 rounded-xl text-sm font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
              >
                {savingDb ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="w-4 h-4" />
                )}
                <span>
                  {savingDb
                    ? 'Menyimpan ke Database GitHub...'
                    : 'Simpan Profil Biometrik ke Sistem'}
                </span>
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
