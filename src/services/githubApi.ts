import {
  ActivityLog,
  AttendanceRecord,
  AuthUser,
  ClassHomeroom,
  GitHubDbStatus,
  GitHubRepoSummary,
  SchoolConfig,
  SecurityCheckItem,
  Student,
  Teacher,
  UserRole,
} from '../types';

const REQUEST_TIMEOUT_MS = 22000;

// Session token held strictly in memory (never stored in localStorage)
let memoryAuthToken = '';

export function setApiAuthToken(token: string): void {
  memoryAuthToken = token;
}

export function clearApiAuthToken(): void {
  memoryAuthToken = '';
}

export function getApiAuthToken(): string {
  return memoryAuthToken;
}

export class ApiError extends Error {
  status: number;
  isNetworkError: boolean;

  constructor(message: string, status = 0, isNetworkError = false) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.isNetworkError = isNetworkError;
  }
}

async function requestJson<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  const headers = new Headers(options.headers || {});
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (memoryAuthToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${memoryAuthToken}`);
  }

  try {
    const response = await fetch(path, {
      ...options,
      credentials: 'include',
      headers,
      signal: controller.signal,
    });

    const rawText = await response.text();
    let parsed: Record<string, unknown> = {};
    if (rawText) {
      try {
        parsed = JSON.parse(rawText) as Record<string, unknown>;
      } catch {
        throw new ApiError(
          `Respons server tidak valid (HTTP ${response.status}).`,
          response.status
        );
      }
    }

    if (!response.ok || parsed.success === false) {
      const msg =
        typeof parsed.message === 'string' && parsed.message
          ? parsed.message
          : `Permintaan gagal (HTTP ${response.status}).`;
      throw new ApiError(msg, response.status);
    }

    return parsed as T;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    if (err instanceof Error && err.name === 'AbortError') {
      throw new ApiError(
        'Koneksi ke server/GitHub API kehabisan waktu. Periksa internet dan coba lagi.',
        0,
        true
      );
    }
    throw new ApiError(
      err instanceof Error
        ? `Kegagalan jaringan: ${err.message}`
        : 'Tidak dapat terhubung ke server aplikasi.',
      0,
      true
    );
  } finally {
    window.clearTimeout(timer);
  }
}

export interface AuthStatusResponse {
  success: boolean;
  githubConfigured: boolean;
  tokenConfigured: boolean;
  repoConfigured: boolean;
  oauthConfigured: boolean;
  oauthConnected: boolean;
  tablesReady: boolean;
  needsBootstrap: boolean;
  securityVerified: boolean;
  schoolName: string;
  repoFullName?: string;
  config?: Partial<SchoolConfig> | null;
  message?: string;
}

export interface BootstrapResponse {
  success: boolean;
  data: {
    config: Partial<SchoolConfig> | null;
    securityVerified: boolean;
    homerooms: ClassHomeroom[];
    students: Array<Omit<Student, 'faceSamples'>>;
    teachers: Array<Omit<Teacher, 'faceSamples'>>;
    attendance: AttendanceRecord[];
  };
  role: UserRole;
}

export const githubApi = {
  // 1. Health, OAuth & GitHub Repo Database Setup
  checkHealth() {
    return requestJson<{
      success: boolean;
      githubConfigured: boolean;
      githubConnected: boolean;
      tokenConfigured?: boolean;
      repoConfigured?: boolean;
      oauthConfigured?: boolean;
      database?: string;
      message: string;
    }>('/api/health');
  },

  getGitHubStatus() {
    return requestJson<{
      success: boolean;
      status: GitHubDbStatus;
    }>('/api/github/status');
  },

  getGitHubOAuthUrl() {
    return requestJson<{
      success: boolean;
      url: string;
    }>('/api/github/oauth/url');
  },

  disconnectGitHubOAuth() {
    return requestJson<{
      success: boolean;
      message: string;
    }>('/api/github/oauth/disconnect', {
      method: 'POST',
    });
  },

  listGitHubRepos() {
    return requestJson<{
      success: boolean;
      data: GitHubRepoSummary[];
    }>('/api/github/repos');
  },

  initGitHubDatabase(payload: {
    mode: 'create' | 'existing' | 'init_tables';
    owner?: string;
    repoName?: string;
    branch?: string;
    isPrivate?: boolean;
  }) {
    return requestJson<{
      success: boolean;
      owner: string;
      repo: string;
      branch: string;
      createdFiles: string[];
      message: string;
    }>('/api/github/init', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  // 2. Auth & Bootstrap
  getAuthStatus() {
    return requestJson<AuthStatusResponse>('/api/auth/status');
  },

  async bootstrapAdmin(payload: { username: string; fullName: string; password: string }) {
    const res = await requestJson<{
      success: boolean;
      message: string;
      token: string;
      user: AuthUser;
    }>('/api/auth/bootstrap', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    setApiAuthToken(res.token);
    return res;
  },

  async login(username: string, password: string) {
    const res = await requestJson<{
      success: boolean;
      message: string;
      token: string;
      user: AuthUser;
    }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    });
    setApiAuthToken(res.token);
    return res;
  },

  async logout() {
    try {
      await requestJson<{ success: boolean; message: string }>('/api/auth/logout', {
        method: 'POST',
      });
    } finally {
      clearApiAuthToken();
    }
  },

  // 3. Initial Data Load
  fetchBootstrapData() {
    return requestJson<BootstrapResponse>('/api/bootstrap');
  },

  // 4. SISWA
  listStudents(includeInactive = false) {
    const qs = includeInactive ? '?includeInactive=true' : '';
    return requestJson<{
      success: boolean;
      data: Array<Omit<Student, 'faceSamples'>>;
      total: number;
    }>(`/api/students${qs}`);
  },

  createStudent(student: Omit<Student, 'faceSamples'>) {
    return requestJson<{ success: boolean; message: string; id: string }>('/api/students', {
      method: 'POST',
      body: JSON.stringify({
        id: student.id,
        nis: student.nis,
        name: student.name,
        major: student.major,
        grade: student.grade,
        parentPhone: student.parentPhone,
        parentName: student.parentName,
        biometricEnrolled: student.biometricEnrolled,
        biometricSampleCount: student.biometricSampleCount,
      }),
    });
  },

  bulkImportStudents(students: Array<Omit<Student, 'faceSamples'>>) {
    return requestJson<{
      success: boolean;
      message: string;
      inserted: number;
      skipped: number;
    }>('/api/students/bulk', {
      method: 'POST',
      body: JSON.stringify({
        students: students.map((s) => ({
          id: s.id,
          nis: s.nis,
          name: s.name,
          major: s.major,
          grade: s.grade,
          parentPhone: s.parentPhone,
          parentName: s.parentName,
        })),
      }),
    });
  },

  updateStudent(id: string, patch: Partial<Omit<Student, 'faceSamples'>>) {
    return requestJson<{ success: boolean; message: string }>(
      `/api/students/${encodeURIComponent(id)}`,
      {
        method: 'PUT',
        body: JSON.stringify(patch),
      }
    );
  },

  deactivateStudent(id: string) {
    return requestJson<{ success: boolean; message: string }>(
      `/api/students/${encodeURIComponent(id)}/deactivate`,
      { method: 'POST' }
    );
  },

  // 5. GURU
  listTeachers(includeInactive = false) {
    const qs = includeInactive ? '?includeInactive=true' : '';
    return requestJson<{
      success: boolean;
      data: Array<Omit<Teacher, 'faceSamples'>>;
      total: number;
    }>(`/api/teachers${qs}`);
  },

  createTeacher(teacher: Omit<Teacher, 'faceSamples'>) {
    return requestJson<{ success: boolean; message: string; id: string }>('/api/teachers', {
      method: 'POST',
      body: JSON.stringify({
        id: teacher.id,
        nuptk: teacher.nuptk,
        name: teacher.name,
        subject: teacher.subject,
        phone: teacher.phone,
        teachingDays: teacher.teachingDays,
        teachingHours: teacher.teachingHours,
        scheduleEntries: teacher.scheduleEntries,
        biometricEnrolled: teacher.biometricEnrolled,
        biometricSampleCount: teacher.biometricSampleCount,
      }),
    });
  },

  bulkImportTeachers(teachers: Array<Omit<Teacher, 'faceSamples'>>) {
    return requestJson<{
      success: boolean;
      message: string;
      inserted: number;
      skipped: number;
    }>('/api/teachers/bulk', {
      method: 'POST',
      body: JSON.stringify({
        teachers: teachers.map((t) => ({
          id: t.id,
          nuptk: t.nuptk,
          name: t.name,
          subject: t.subject,
          phone: t.phone,
          teachingDays: t.teachingDays,
          teachingHours: t.teachingHours,
          scheduleEntries: t.scheduleEntries,
        })),
      }),
    });
  },

  updateTeacher(id: string, patch: Partial<Omit<Teacher, 'faceSamples'>>) {
    return requestJson<{ success: boolean; message: string }>(
      `/api/teachers/${encodeURIComponent(id)}`,
      {
        method: 'PUT',
        body: JSON.stringify(patch),
      }
    );
  },

  deactivateTeacher(id: string) {
    return requestJson<{ success: boolean; message: string }>(
      `/api/teachers/${encodeURIComponent(id)}/deactivate`,
      { method: 'POST' }
    );
  },

  // 6. KELAS
  listClasses() {
    return requestJson<{ success: boolean; data: ClassHomeroom[]; total: number }>('/api/classes');
  },

  saveClasses(homerooms: ClassHomeroom[]) {
    return requestJson<{ success: boolean; message: string }>('/api/classes', {
      method: 'PUT',
      body: JSON.stringify({ homerooms }),
    });
  },

  // 7. ABSENSI
  listAttendance(filters?: {
    date?: string;
    startDate?: string;
    endDate?: string;
    classKey?: string;
    personId?: string;
    personType?: string;
  }) {
    const params = new URLSearchParams();
    if (filters?.date) params.set('date', filters.date);
    if (filters?.startDate) params.set('startDate', filters.startDate);
    if (filters?.endDate) params.set('endDate', filters.endDate);
    if (filters?.classKey) params.set('classKey', filters.classKey);
    if (filters?.personId) params.set('personId', filters.personId);
    if (filters?.personType) params.set('personType', filters.personType);
    const qs = params.toString() ? `?${params.toString()}` : '';
    return requestJson<{ success: boolean; data: AttendanceRecord[]; total: number }>(
      `/api/attendance${qs}`
    );
  },

  recordAttendance(record: AttendanceRecord) {
    return requestJson<{ success: boolean; message: string; id: string }>('/api/attendance', {
      method: 'POST',
      body: JSON.stringify(record),
    });
  },

  // 8. PENGATURAN
  saveSettings(config: SchoolConfig) {
    const safeConfig = {
      ...config,
      waConfig: { ...config.waConfig, apiToken: '' },
      syncConfig: { gasUrl: '', apiKey: '', lastSyncedAt: config.syncConfig.lastSyncedAt },
    };
    return requestJson<{ success: boolean; message: string }>('/api/settings', {
      method: 'PUT',
      body: JSON.stringify({ config: safeConfig }),
    });
  },

  // 9. USERS & LOG_AKTIVITAS
  listUsers() {
    return requestJson<{ success: boolean; data: AuthUser[]; total: number }>('/api/users');
  },

  createUser(payload: {
    username: string;
    fullName: string;
    password: string;
    role: UserRole;
    teacherId?: string;
  }) {
    return requestJson<{ success: boolean; message: string }>('/api/users', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  deactivateUser(id: string) {
    return requestJson<{ success: boolean; message: string }>(
      `/api/users/${encodeURIComponent(id)}/deactivate`,
      { method: 'POST' }
    );
  },

  listActivityLogs() {
    return requestJson<{ success: boolean; data: ActivityLog[]; total: number }>('/api/logs');
  },

  // 10. WA Gateway & Security Self-Test
  sendWaServer(payload: {
    mode: string;
    apiUrl?: string;
    phone: string;
    message: string;
    studentName?: string;
    classKey?: string;
  }) {
    return requestJson<{ success: boolean; status: string; message: string }>('/api/wa/send', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  verifySecurity() {
    return requestJson<{
      success: boolean;
      checks: SecurityCheckItem[];
      message?: string;
    }>('/api/security/verify', { method: 'POST' });
  },
};
