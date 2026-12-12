import { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { DEFAULT_CONFIG, DEFAULT_HOMEROOMS } from '../data/defaults';
import {
  AppData,
  AttendanceRecord,
  ClassHomeroom,
  SchoolConfig,
  Student,
  Teacher,
  WhatsAppLog,
} from '../types';
import {
  db,
  handleFirestoreError,
  isBootstrapAdminEmail,
  OperationType,
} from '../firebase';

function sanitizeId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 128);
  return cleaned || `id_${Date.now()}`;
}

function getScopedDocId(base: string, user: User): string {
  if (isBootstrapAdminEmail(user.email)) {
    return sanitizeId(base);
  }
  return sanitizeId(`${user.uid}_${base}`);
}

function clampStr(val: string | undefined, max: number, fallback = ''): string {
  return (val ?? fallback).slice(0, max);
}

function sanitizeFaceSamples(samples: Student['faceSamples']): Student['faceSamples'] {
  return (samples || []).slice(0, 5).map((s) => ({
    angle: s.angle,
    descriptor: (s.descriptor || []).slice(0, 128),
    thumbnail: clampStr(s.thumbnail, 60000),
    capturedAt: clampStr(s.capturedAt, 40),
  }));
}

export async function upsertUserProfile(user: User): Promise<void> {
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  const role = isBootstrapAdminEmail(user.email) ? 'admin' : 'operator';
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, {
        email: clampStr(user.email || '', 200, 'user@example.com'),
        displayName: clampStr(user.displayName || user.email || 'Pengguna', 120),
        role,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        uid: user.uid,
        email: clampStr(user.email || '', 200, 'user@example.com'),
        displayName: clampStr(user.displayName || user.email || 'Pengguna', 120),
        role,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function saveConfigToFirestore(config: SchoolConfig, user: User): Promise<void> {
  const docId = getScopedDocId('main', user);
  const settingPath = `schoolSettings/${docId}`;
  const secretPath = `schoolSecrets/${docId}`;
  const settingRef = doc(db, 'schoolSettings', docId);
  const secretRef = doc(db, 'schoolSecrets', docId);

  const settingMutable = {
    schoolName: clampStr(config.schoolName, 120, DEFAULT_CONFIG.schoolName),
    schoolAddress: clampStr(config.schoolAddress, 240),
    principalName: clampStr(config.principalName, 120, DEFAULT_CONFIG.principalName),
    developerName: clampStr(config.developerName, 120, DEFAULT_CONFIG.developerName),
    academicYear: clampStr(config.academicYear, 30, DEFAULT_CONFIG.academicYear),
    semester: config.semester === 'Genap' ? 'Genap' : 'Ganjil',
    entryTimeLimit: clampStr(config.entryTimeLimit, 10, '07:00'),
    exitTimeLimit: clampStr(config.exitTimeLimit, 10, '14:00'),
    activeDays: (config.activeDays || []).slice(0, 7),
    periodSlots: (config.periodSlots || []).slice(0, 8),
    adminOverrideSchedule: Boolean(config.adminOverrideSchedule),
    faceMatchThreshold: Math.min(99, Math.max(50, Number(config.faceMatchThreshold) || 72)),
    locationConfig: {
      enabled: Boolean(config.locationConfig.enabled),
      schoolLat: Number(config.locationConfig.schoolLat) || -7.0958,
      schoolLng: Number(config.locationConfig.schoolLng) || 112.3133,
      radiusMeters: Math.min(5000, Math.max(20, Number(config.locationConfig.radiusMeters) || 100)),
      maxAccuracyMeters: Math.min(
        2000,
        Math.max(20, Number(config.locationConfig.maxAccuracyMeters) || 150)
      ),
      requireSchoolPin: Boolean(config.locationConfig.requireSchoolPin),
      schoolPin: clampStr(config.locationConfig.schoolPin, 32),
      allowAdminBypass: Boolean(config.locationConfig.allowAdminBypass),
    },
    waMode: config.waConfig.mode,
    waAutoSend: Boolean(config.waConfig.autoSend),
    waTemplate: clampStr(config.waConfig.template, 2000),
    updatedAt: serverTimestamp(),
  };

  try {
    const snap = await getDoc(settingRef);
    if (snap.exists()) {
      await updateDoc(settingRef, settingMutable);
    } else {
      await setDoc(settingRef, {
        ownerUid: user.uid,
        ...settingMutable,
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, settingPath);
  }

  const secretMutable: Record<string, unknown> = {
    waApiToken: clampStr(config.waConfig.apiToken, 500),
    waApiUrl: clampStr(config.waConfig.apiUrl, 500),
    gasUrl: clampStr(config.syncConfig.gasUrl, 500),
    gasApiKey: clampStr(config.syncConfig.apiKey, 500),
    updatedAt: serverTimestamp(),
  };
  if (config.syncConfig.lastSyncedAt) {
    secretMutable.lastSyncedAt = clampStr(config.syncConfig.lastSyncedAt, 80);
  }

  try {
    const snap = await getDoc(secretRef);
    if (snap.exists()) {
      await updateDoc(secretRef, secretMutable);
    } else {
      await setDoc(secretRef, {
        ownerUid: user.uid,
        ...secretMutable,
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, secretPath);
  }
}

export async function saveHomeroomToFirestore(hr: ClassHomeroom, user: User): Promise<void> {
  const docId = getScopedDocId(hr.classKey, user);
  const path = `homerooms/${docId}`;
  const ref = doc(db, 'homerooms', docId);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, {
        waliKelas: clampStr(hr.waliKelas, 120),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ownerUid: user.uid,
        classKey: clampStr(hr.classKey, 20),
        major: hr.major,
        grade: hr.grade,
        waliKelas: clampStr(hr.waliKelas, 120),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function saveStudentToFirestore(student: Student, user: User): Promise<void> {
  const docId = sanitizeId(student.id);
  const path = `students/${docId}`;
  const ref = doc(db, 'students', docId);
  const mutable: Record<string, unknown> = {
    nis: clampStr(student.nis, 40, '-'),
    name: clampStr(student.name, 120, 'Murid'),
    major: student.major,
    grade: student.grade,
    parentPhone: clampStr(student.parentPhone || '628000000000', 30),
    faceSamples: sanitizeFaceSamples(student.faceSamples),
    updatedAt: serverTimestamp(),
  };
  if (student.parentName) {
    mutable.parentName = clampStr(student.parentName, 120);
  }

  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, mutable);
    } else {
      await setDoc(ref, {
        ownerUid: user.uid,
        ...mutable,
        createdAtStr: clampStr(student.createdAt, 30, new Date().toISOString().slice(0, 10)),
        createdAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function deleteStudentFromFirestore(studentId: string): Promise<void> {
  const docId = sanitizeId(studentId);
  const path = `students/${docId}`;
  try {
    await deleteDoc(doc(db, 'students', docId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function saveTeacherToFirestore(teacher: Teacher, user: User): Promise<void> {
  const docId = sanitizeId(teacher.id);
  const path = `teachers/${docId}`;
  const ref = doc(db, 'teachers', docId);
  const mutable: Record<string, unknown> = {
    nuptk: clampStr(teacher.nuptk, 40, '-'),
    name: clampStr(teacher.name, 120, 'Guru'),
    subject: clampStr(teacher.subject, 120, 'Mapel'),
    teachingDays: (teacher.teachingDays || []).slice(0, 7),
    teachingHours: (teacher.teachingHours || []).slice(0, 8),
    scheduleEntries: (teacher.scheduleEntries || []).slice(0, 48),
    faceSamples: sanitizeFaceSamples(teacher.faceSamples),
    updatedAt: serverTimestamp(),
  };
  if (teacher.phone) {
    mutable.phone = clampStr(teacher.phone, 30);
  }

  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, mutable);
    } else {
      await setDoc(ref, {
        ownerUid: user.uid,
        ...mutable,
        createdAtStr: clampStr(teacher.createdAt, 30, new Date().toISOString().slice(0, 10)),
        createdAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function deleteTeacherFromFirestore(teacherId: string): Promise<void> {
  const docId = sanitizeId(teacherId);
  const path = `teachers/${docId}`;
  try {
    await deleteDoc(doc(db, 'teachers', docId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function saveAttendanceToFirestore(
  record: AttendanceRecord,
  user: User
): Promise<void> {
  const docId = sanitizeId(record.id);
  const path = `attendance/${docId}`;
  const ref = doc(db, 'attendance', docId);
  const payload: Record<string, unknown> = {
    ownerUid: user.uid,
    personId: clampStr(record.personId, 128),
    personType: record.personType,
    personName: clampStr(record.personName, 120),
    identifier: clampStr(record.identifier, 40, '-'),
    date: clampStr(record.date, 20),
    time: clampStr(record.time, 20),
    timestamp: Number(record.timestamp) || Date.now(),
    scanType: record.scanType,
    status: record.status,
    confidence: Math.min(100, Math.max(0, Number(record.confidence) || 0)),
    livenessPassed: Boolean(record.livenessPassed),
    createdAt: serverTimestamp(),
  };
  if (record.major) payload.major = record.major;
  if (record.grade) payload.grade = record.grade;
  if (record.classKey) payload.classKey = clampStr(record.classKey, 20);
  if (record.subject) payload.subject = clampStr(record.subject, 120);
  if (record.periodNumber !== undefined) payload.periodNumber = Number(record.periodNumber);
  if (record.scheduleCompliance) {
    payload.scheduleCompliance = clampStr(record.scheduleCompliance, 60);
  }
  if (record.notes) payload.notes = clampStr(record.notes, 300);
  if (record.waStatus) payload.waStatus = clampStr(record.waStatus, 40);
  if (record.locationVerified !== undefined) {
    payload.locationVerified = Boolean(record.locationVerified);
  }
  if (record.locationDistanceMeters !== undefined) {
    payload.locationDistanceMeters = Number(record.locationDistanceMeters);
  }
  if (record.locationAccuracyMeters !== undefined) {
    payload.locationAccuracyMeters = Number(record.locationAccuracyMeters);
  }

  try {
    await setDoc(ref, payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function saveWaLogToFirestore(log: WhatsAppLog, user: User): Promise<void> {
  const docId = sanitizeId(log.id);
  const path = `waLogs/${docId}`;
  const ref = doc(db, 'waLogs', docId);
  const payload: Record<string, unknown> = {
    ownerUid: user.uid,
    attendanceId: clampStr(log.attendanceId, 128),
    studentId: clampStr(log.studentId, 128),
    studentName: clampStr(log.studentName, 120),
    classKey: clampStr(log.classKey, 20, '-'),
    parentPhone: clampStr(log.parentPhone || '628000000000', 30),
    message: clampStr(log.message, 2500, '-'),
    gatewayMode: log.gatewayMode,
    status: log.status,
    timestamp: clampStr(log.timestamp, 40),
    waLink: clampStr(log.waLink, 3000, 'https://wa.me/'),
    createdAt: serverTimestamp(),
  };
  if (log.responseDetail) payload.responseDetail = clampStr(log.responseDetail, 500);

  try {
    await setDoc(ref, payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function markWaLogSentInFirestore(logId: string): Promise<void> {
  const docId = sanitizeId(logId);
  const path = `waLogs/${docId}`;
  try {
    await updateDoc(doc(db, 'waLogs', docId), {
      status: 'Terkirim',
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function syncAllLocalToFirestore(data: AppData, user: User): Promise<number> {
  let count = 0;
  await saveConfigToFirestore(data.config, user);
  count += 1;

  for (const hr of data.homerooms) {
    await saveHomeroomToFirestore(hr, user);
    count += 1;
  }
  for (const stu of data.students) {
    await saveStudentToFirestore(stu, user);
    count += 1;
  }
  for (const tch of data.teachers) {
    await saveTeacherToFirestore(tch, user);
    count += 1;
  }

  // Batch attendance & waLogs efficiently
  const batch = writeBatch(db);
  let batchOps = 0;
  for (const att of data.attendance.slice(0, 200)) {
    const docId = sanitizeId(att.id);
    const ref = doc(db, 'attendance', docId);
    const existingSnap = await getDoc(ref);
    if (!existingSnap.exists()) {
      batch.set(ref, {
        ownerUid: user.uid,
        personId: clampStr(att.personId, 128),
        personType: att.personType,
        personName: clampStr(att.personName, 120),
        identifier: clampStr(att.identifier, 40, '-'),
        ...(att.major ? { major: att.major } : {}),
        ...(att.grade ? { grade: att.grade } : {}),
        ...(att.classKey ? { classKey: clampStr(att.classKey, 20) } : {}),
        ...(att.subject ? { subject: clampStr(att.subject, 120) } : {}),
        date: clampStr(att.date, 20),
        time: clampStr(att.time, 20),
        timestamp: Number(att.timestamp) || Date.now(),
        scanType: att.scanType,
        status: att.status,
        confidence: Math.min(100, Math.max(0, Number(att.confidence) || 0)),
        livenessPassed: Boolean(att.livenessPassed),
        ...(att.periodNumber !== undefined ? { periodNumber: Number(att.periodNumber) } : {}),
        ...(att.scheduleCompliance
          ? { scheduleCompliance: clampStr(att.scheduleCompliance, 60) }
          : {}),
        ...(att.notes ? { notes: clampStr(att.notes, 300) } : {}),
        ...(att.waStatus ? { waStatus: clampStr(att.waStatus, 40) } : {}),
        ...(att.locationVerified !== undefined
          ? { locationVerified: Boolean(att.locationVerified) }
          : {}),
        ...(att.locationDistanceMeters !== undefined
          ? { locationDistanceMeters: Number(att.locationDistanceMeters) }
          : {}),
        ...(att.locationAccuracyMeters !== undefined
          ? { locationAccuracyMeters: Number(att.locationAccuracyMeters) }
          : {}),
        createdAt: serverTimestamp(),
      });
      batchOps += 1;
      count += 1;
    }
  }
  for (const log of data.waLogs.slice(0, 150)) {
    const docId = sanitizeId(log.id);
    const ref = doc(db, 'waLogs', docId);
    const existingSnap = await getDoc(ref);
    if (!existingSnap.exists()) {
      batch.set(ref, {
        ownerUid: user.uid,
        attendanceId: clampStr(log.attendanceId, 128),
        studentId: clampStr(log.studentId, 128),
        studentName: clampStr(log.studentName, 120),
        classKey: clampStr(log.classKey, 20, '-'),
        parentPhone: clampStr(log.parentPhone || '628000000000', 30),
        message: clampStr(log.message, 2500, '-'),
        gatewayMode: log.gatewayMode,
        status: log.status,
        timestamp: clampStr(log.timestamp, 40),
        waLink: clampStr(log.waLink, 3000, 'https://wa.me/'),
        ...(log.responseDetail ? { responseDetail: clampStr(log.responseDetail, 500) } : {}),
        createdAt: serverTimestamp(),
      });
      batchOps += 1;
      count += 1;
    }
  }
  if (batchOps > 0) {
    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'attendance');
    }
  }
  return count;
}

export interface RemoteConfigPatch {
  schoolName?: string;
  schoolAddress?: string;
  principalName?: string;
  developerName?: string;
  academicYear?: string;
  semester?: 'Ganjil' | 'Genap';
  entryTimeLimit?: string;
  exitTimeLimit?: string;
  activeDays?: SchoolConfig['activeDays'];
  periodSlots?: SchoolConfig['periodSlots'];
  adminOverrideSchedule?: boolean;
  faceMatchThreshold?: number;
  locationConfig?: SchoolConfig['locationConfig'];
  waConfig?: Partial<SchoolConfig['waConfig']>;
  syncConfig?: Partial<SchoolConfig['syncConfig']>;
}

export interface FirestoreSyncCallbacks {
  onConfigMerged: (partial: RemoteConfigPatch) => void;
  onHomeroomsSynced: (homerooms: ClassHomeroom[]) => void;
  onStudentsSynced: (students: Student[]) => void;
  onTeachersSynced: (teachers: Teacher[]) => void;
  onAttendanceSynced: (records: AttendanceRecord[]) => void;
  onWaLogsSynced: (logs: WhatsAppLog[]) => void;
  onError: (err: Error) => void;
}

export function subscribeFirestoreCollections(
  user: User,
  callbacks: FirestoreSyncCallbacks
): () => void {
  const isBootstrap = isBootstrapAdminEmail(user.email);
  const makeQuery = (colName: string, maxDocs = 500) =>
    isBootstrap
      ? query(collection(db, colName), limit(maxDocs))
      : query(collection(db, colName), where('ownerUid', '==', user.uid), limit(maxDocs));

  const unsubs: Array<() => void> = [];

  const handleSnapError = (path: string) => (err: unknown) => {
    try {
      handleFirestoreError(err, OperationType.GET, path);
    } catch (wrapped) {
      callbacks.onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
    }
  };

  // 1. schoolSettings
  unsubs.push(
    onSnapshot(
      makeQuery('schoolSettings'),
      (snap) => {
        if (snap.empty) return;
        const d = snap.docs[0].data();
        callbacks.onConfigMerged({
          schoolName: d.schoolName ?? DEFAULT_CONFIG.schoolName,
          schoolAddress: d.schoolAddress ?? DEFAULT_CONFIG.schoolAddress,
          principalName: d.principalName ?? DEFAULT_CONFIG.principalName,
          developerName: d.developerName ?? DEFAULT_CONFIG.developerName,
          academicYear: d.academicYear ?? DEFAULT_CONFIG.academicYear,
          semester: d.semester ?? DEFAULT_CONFIG.semester,
          entryTimeLimit: d.entryTimeLimit ?? DEFAULT_CONFIG.entryTimeLimit,
          exitTimeLimit: d.exitTimeLimit ?? DEFAULT_CONFIG.exitTimeLimit,
          activeDays: d.activeDays ?? DEFAULT_CONFIG.activeDays,
          periodSlots: d.periodSlots ?? DEFAULT_CONFIG.periodSlots,
          adminOverrideSchedule: Boolean(d.adminOverrideSchedule),
          faceMatchThreshold: Number(d.faceMatchThreshold) || DEFAULT_CONFIG.faceMatchThreshold,
          locationConfig: {
            ...DEFAULT_CONFIG.locationConfig,
            ...(d.locationConfig ?? {}),
          },
          waConfig: {
            mode: d.waMode ?? DEFAULT_CONFIG.waConfig.mode,
            autoSend:
              d.waAutoSend !== undefined
                ? Boolean(d.waAutoSend)
                : DEFAULT_CONFIG.waConfig.autoSend,
            template: d.waTemplate ?? DEFAULT_CONFIG.waConfig.template,
          },
        });
      },
      handleSnapError('schoolSettings')
    )
  );

  // 2. schoolSecrets
  unsubs.push(
    onSnapshot(
      makeQuery('schoolSecrets'),
      (snap) => {
        if (snap.empty) return;
        const d = snap.docs[0].data();
        callbacks.onConfigMerged({
          waConfig: {
            apiToken: d.waApiToken ?? '',
            apiUrl: d.waApiUrl ?? '',
          },
          syncConfig: {
            gasUrl: d.gasUrl ?? '',
            apiKey: d.gasApiKey ?? '',
            lastSyncedAt: d.lastSyncedAt,
          },
        });
      },
      handleSnapError('schoolSecrets')
    )
  );

  // 3. homerooms
  unsubs.push(
    onSnapshot(
      makeQuery('homerooms'),
      (snap) => {
        if (snap.empty) return;
        const remoteMap = new Map<string, ClassHomeroom>();
        snap.docs.forEach((docSnap) => {
          const d = docSnap.data();
          if (d.classKey) {
            remoteMap.set(String(d.classKey), {
              classKey: String(d.classKey),
              major: d.major,
              grade: d.grade,
              waliKelas: String(d.waliKelas || ''),
            });
          }
        });
        const merged = DEFAULT_HOMEROOMS.map((h) => remoteMap.get(h.classKey) ?? h);
        callbacks.onHomeroomsSynced(merged);
      },
      handleSnapError('homerooms')
    )
  );

  // 4. students
  unsubs.push(
    onSnapshot(
      makeQuery('students'),
      (snap) => {
        const list: Student[] = snap.docs.map((docSnap) => {
          const d = docSnap.data();
          return {
            id: docSnap.id,
            nis: String(d.nis || ''),
            name: String(d.name || ''),
            major: d.major,
            grade: d.grade,
            parentPhone: String(d.parentPhone || ''),
            parentName: d.parentName ? String(d.parentName) : undefined,
            faceSamples: Array.isArray(d.faceSamples) ? d.faceSamples : [],
            createdAt: String(d.createdAtStr || ''),
          };
        });
        callbacks.onStudentsSynced(list);
      },
      handleSnapError('students')
    )
  );

  // 5. teachers
  unsubs.push(
    onSnapshot(
      makeQuery('teachers'),
      (snap) => {
        const list: Teacher[] = snap.docs.map((docSnap) => {
          const d = docSnap.data();
          return {
            id: docSnap.id,
            nuptk: String(d.nuptk || ''),
            name: String(d.name || ''),
            subject: String(d.subject || ''),
            phone: d.phone ? String(d.phone) : undefined,
            teachingDays: Array.isArray(d.teachingDays) ? d.teachingDays : [],
            teachingHours: Array.isArray(d.teachingHours) ? d.teachingHours : [],
            scheduleEntries: Array.isArray(d.scheduleEntries) ? d.scheduleEntries : [],
            faceSamples: Array.isArray(d.faceSamples) ? d.faceSamples : [],
            createdAt: String(d.createdAtStr || ''),
          };
        });
        callbacks.onTeachersSynced(list);
      },
      handleSnapError('teachers')
    )
  );

  // 6. attendance
  unsubs.push(
    onSnapshot(
      makeQuery('attendance'),
      (snap) => {
        const list: AttendanceRecord[] = snap.docs
          .map((docSnap) => {
            const d = docSnap.data();
            return {
              id: docSnap.id,
              personId: String(d.personId || ''),
              personType: d.personType,
              personName: String(d.personName || ''),
              identifier: String(d.identifier || ''),
              major: d.major,
              grade: d.grade,
              classKey: d.classKey,
              subject: d.subject,
              date: String(d.date || ''),
              time: String(d.time || ''),
              timestamp: Number(d.timestamp) || 0,
              scanType: d.scanType,
              status: d.status,
              confidence: Number(d.confidence) || 0,
              livenessPassed: Boolean(d.livenessPassed),
              periodNumber: d.periodNumber !== undefined ? Number(d.periodNumber) : undefined,
              scheduleCompliance: d.scheduleCompliance,
              notes: d.notes,
              waStatus: d.waStatus,
              locationVerified:
                d.locationVerified !== undefined ? Boolean(d.locationVerified) : undefined,
              locationDistanceMeters:
                d.locationDistanceMeters !== undefined
                  ? Number(d.locationDistanceMeters)
                  : undefined,
              locationAccuracyMeters:
                d.locationAccuracyMeters !== undefined
                  ? Number(d.locationAccuracyMeters)
                  : undefined,
            };
          })
          .sort((a, b) => b.timestamp - a.timestamp);
        callbacks.onAttendanceSynced(list);
      },
      handleSnapError('attendance')
    )
  );

  // 7. waLogs
  unsubs.push(
    onSnapshot(
      makeQuery('waLogs'),
      (snap) => {
        const list: WhatsAppLog[] = snap.docs
          .map((docSnap) => {
            const d = docSnap.data();
            return {
              id: docSnap.id,
              attendanceId: String(d.attendanceId || ''),
              studentId: String(d.studentId || ''),
              studentName: String(d.studentName || ''),
              classKey: String(d.classKey || ''),
              parentPhone: String(d.parentPhone || ''),
              message: String(d.message || ''),
              gatewayMode: d.gatewayMode,
              status: d.status,
              timestamp: String(d.timestamp || ''),
              waLink: String(d.waLink || ''),
              responseDetail: d.responseDetail,
            };
          })
          .sort((a, b) => b.timestamp.localeCompare(a.timestamp));
        callbacks.onWaLogsSynced(list);
      },
      handleSnapError('waLogs')
    )
  );

  return () => {
    unsubs.forEach((u) => u());
  };
}
