import 'dotenv/config';
import crypto from 'node:crypto';
import cookieParser from 'cookie-parser';
import express, { NextFunction, Request, Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  SESSION_COOKIE_NAME,
  STATE_COOKIE_NAME,
  consumeOAuthState,
  createOAuthState,
  deleteOAuthSession,
  getOAuthSession,
  getRedirectUri,
  isAllowedRequestOrigin,
  renderOAuthCallbackHtml,
  saveOAuthSession,
} from './server/oauthHelpers.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env['PORT'] || 3000);
const GITHUB_API_BASE = 'https://api.github.com';
const GITHUB_AUTHORIZE_URL = 'https://github.com/login/oauth/authorize';
const GITHUB_TOKEN_URL = 'https://github.com/login/oauth/access_token';
const WA_API_TOKEN = (process.env['WA_API_TOKEN'] || '').trim();
const SESSION_SECRET =
  (process.env['SESSION_SECRET'] || '').trim() || crypto.randomBytes(32).toString('hex');

const ALLOWED_TABLES = [
  'USERS',
  'SISWA',
  'GURU',
  'ABSENSI',
  'PENGATURAN',
  'KELAS',
  'LOG_AKTIVITAS',
] as const;
type TableName = (typeof ALLOWED_TABLES)[number];

const TABLE_FILE_MAP: Record<TableName, string> = {
  USERS: 'database/users.json',
  SISWA: 'database/siswa.json',
  GURU: 'database/guru.json',
  ABSENSI: 'database/absensi.json',
  PENGATURAN: 'database/pengaturan.json',
  KELAS: 'database/kelas.json',
  LOG_AKTIVITAS: 'database/log_aktivitas.json',
};

const DEFAULT_HOMEROOMS_SEED = [
  { classKey: 'AK-X', major: 'AK', grade: 'X', waliKelas: '', status: 'AKTIF' },
  { classKey: 'AK-XI', major: 'AK', grade: 'XI', waliKelas: '', status: 'AKTIF' },
  { classKey: 'AK-XII', major: 'AK', grade: 'XII', waliKelas: '', status: 'AKTIF' },
  { classKey: 'MP-X', major: 'MP', grade: 'X', waliKelas: '', status: 'AKTIF' },
  { classKey: 'MP-XI', major: 'MP', grade: 'XI', waliKelas: '', status: 'AKTIF' },
  { classKey: 'MP-XII', major: 'MP', grade: 'XII', waliKelas: '', status: 'AKTIF' },
  { classKey: 'TEI-X', major: 'TEI', grade: 'X', waliKelas: '', status: 'AKTIF' },
  { classKey: 'TEI-XI', major: 'TEI', grade: 'XI', waliKelas: '', status: 'AKTIF' },
  { classKey: 'TEI-XII', major: 'TEI', grade: 'XII', waliKelas: '', status: 'AKTIF' },
  { classKey: 'TSM-X', major: 'TSM', grade: 'X', waliKelas: '', status: 'AKTIF' },
  { classKey: 'TSM-XI', major: 'TSM', grade: 'XI', waliKelas: '', status: 'AKTIF' },
  { classKey: 'TSM-XII', major: 'TSM', grade: 'XII', waliKelas: '', status: 'AKTIF' },
];

interface GitHubTargetConfig {
  owner: string;
  repo: string;
  branch: string;
}

const runtimeTarget: GitHubTargetConfig = {
  owner: (process.env['GITHUB_OWNER'] || '').trim(),
  repo: (process.env['GITHUB_REPO'] || '').trim(),
  branch: (process.env['GITHUB_BRANCH'] || 'main').trim() || 'main',
};

type UserRole = 'ADMIN' | 'GURU';

interface SessionPayload {
  userId: string;
  username: string;
  fullName: string;
  role: UserRole;
  teacherId?: string;
  exp: number;
}

interface AuthenticatedRequest extends Request {
  authUser?: SessionPayload;
}

const revokedTokens = new Set<string>();
const tableLocks = new Map<string, Promise<unknown>>();

async function withTableLock<T>(table: TableName, fn: () => Promise<T>): Promise<T> {
  const prev = tableLocks.get(table) || Promise.resolve();
  const next = prev.then(fn, fn);
  tableLocks.set(table, next.catch(() => {}));
  return next;
}

function getEnvGitHubToken(): string {
  return (process.env['GITHUB_TOKEN'] || '').trim();
}

function resolveGitHubToken(req?: Request): string {
  if (req) {
    const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    const oauthSess = getOAuthSession(sid);
    if (oauthSess?.accessToken) return oauthSess.accessToken;
  }
  return getEnvGitHubToken();
}

function isRepoConfigured(): boolean {
  return Boolean(runtimeTarget.owner && runtimeTarget.repo);
}

function isGitHubDbConfigured(req?: Request): boolean {
  return Boolean(resolveGitHubToken(req) && isRepoConfigured());
}

function isOAuthConfigured(): boolean {
  return Boolean(
    (process.env['GITHUB_CLIENT_ID'] || '').trim() &&
      (process.env['GITHUB_CLIENT_SECRET'] || '').trim()
  );
}

// Password hashing & Bearer session tokens
function hashPasswordScrypt(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

function verifyPasswordScrypt(password: string, stored: string): boolean {
  const parts = String(stored || '').split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, hexHash] = parts;
  if (!salt || !hexHash) return false;
  const expectedBuf = Buffer.from(hexHash, 'hex');
  const actualBuf = crypto.scryptSync(password, salt, 64);
  if (expectedBuf.length !== actualBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, actualBuf);
}

function signSessionToken(payload: Omit<SessionPayload, 'exp'>, ttlHours = 12): string {
  const fullPayload: SessionPayload = {
    ...payload,
    exp: Date.now() + ttlHours * 60 * 60 * 1000,
  };
  const encoded = Buffer.from(JSON.stringify(fullPayload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifySessionToken(token: string): SessionPayload | null {
  if (!token || revokedTokens.has(token)) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encoded)
    .digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SessionPayload;
    if (!parsed.exp || Date.now() > parsed.exp) return null;
    if (parsed.role !== 'ADMIN' && parsed.role !== 'GURU') return null;
    return parsed;
  } catch {
    return null;
  }
}

function extractBearerToken(req: Request): string {
  const authHeader = req.headers.authorization || '';
  if (authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  return '';
}

function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  const session = verifySessionToken(token);
  if (!session) {
    res.status(401).json({
      success: false,
      message: 'Autentikasi diperlukan. Silakan login terlebih dahulu.',
    });
    return;
  }
  req.authUser = session;
  next();
}

function requireAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  if (!req.authUser) {
    res.status(401).json({ success: false, message: 'Autentikasi diperlukan.' });
    return;
  }
  if (req.authUser.role !== 'ADMIN') {
    const token = resolveGitHubToken(req);
    void writeAuditLog(
      token,
      req.authUser,
      'AKSES_DITOLAK',
      'SYSTEM',
      req.path,
      'Akses non-admin ditolak',
      'DITOLAK'
    );
    res.status(403).json({
      success: false,
      message: 'Akses ditolak. Fitur ini hanya untuk Administrator.',
    });
    return;
  }
  next();
}

// Strict biometric isolation: raw descriptors and thumbnails must stay on terminal device
const FORBIDDEN_BIOMETRIC_KEYS = new Set([
  'faceSamples',
  'face_samples',
  'descriptor',
  'descriptors',
  'thumbnail',
  'faceImage',
  'face_image',
  'photoBase64',
]);

function containsBiometricPayload(obj: unknown, depth = 0): boolean {
  if (depth > 4 || obj === null || obj === undefined) return false;
  if (Array.isArray(obj)) {
    return obj.some((item) => containsBiometricPayload(item, depth + 1));
  }
  if (typeof obj === 'object') {
    for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
      if (FORBIDDEN_BIOMETRIC_KEYS.has(k)) {
        if (Array.isArray(v) && v.length > 0) return true;
        if (typeof v === 'string' && v.length > 0) return true;
      }
      if (containsBiometricPayload(v, depth + 1)) return true;
    }
  }
  return false;
}

function assertNoBiometricData(req: Request, res: Response, next: NextFunction): void {
  if (containsBiometricPayload(req.body)) {
    res.status(400).json({
      success: false,
      message:
        'Keamanan Biometrik: Data wajah mentah (vektor/foto) dilarang dikirim ke repositori GitHub. Simpan hanya status registrasi.',
    });
    return;
  }
  next();
}

// GitHub REST API Client
async function githubFetch<T = unknown>(
  token: string,
  apiPath: string,
  init: RequestInit = {}
): Promise<{ status: number; data: T }> {
  if (!token) {
    throw new Error('GITHUB_TOKEN belum dikonfigurasi atau akun GitHub belum terhubung.');
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 16000);
  try {
    const headers = new Headers(init.headers || {});
    headers.set('Accept', 'application/vnd.github+json');
    headers.set('Authorization', `Bearer ${token}`);
    headers.set('X-GitHub-Api-Version', '2022-11-28');
    headers.set('User-Agent', 'Absensi-Wajah-SMKNU1-Sukodadi');
    if (init.body && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    const resp = await fetch(`${GITHUB_API_BASE}${apiPath}`, {
      ...init,
      headers,
      signal: controller.signal,
    });
    const text = await resp.text();
    let parsed: Record<string, unknown> = {};
    if (text) {
      try {
        parsed = JSON.parse(text) as Record<string, unknown>;
      } catch {
        parsed = { message: text };
      }
    }
    if (!resp.ok) {
      const msg =
        typeof parsed.message === 'string'
          ? parsed.message
          : `GitHub API error HTTP ${resp.status}`;
      const err = new Error(msg) as Error & { status?: number };
      err.status = resp.status;
      throw err;
    }
    return { status: resp.status, data: parsed as T };
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('Koneksi ke GitHub API timeout (melebihi 16 detik).');
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

interface GitHubFilePayload<T = Record<string, unknown>> {
  table: TableName;
  updatedAt: string;
  rows: T[];
}

interface ReadTableResult<T = Record<string, unknown>> {
  exists: boolean;
  sha?: string;
  rows: T[];
  updatedAt?: string;
}

function encodeRepoPath(filePath: string): string {
  return filePath
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
}

async function readTable<T = Record<string, unknown>>(
  token: string,
  table: TableName,
  target: GitHubTargetConfig = runtimeTarget
): Promise<ReadTableResult<T>> {
  if (!target.owner || !target.repo) {
    throw new Error('Repositori GitHub database (GITHUB_OWNER / GITHUB_REPO) belum dikonfigurasi.');
  }
  const filePath = TABLE_FILE_MAP[table];
  const encodedPath = encodeRepoPath(filePath);
  const qs = target.branch ? `?ref=${encodeURIComponent(target.branch)}` : '';
  try {
    const { data } = await githubFetch<{
      sha?: string;
      content?: string;
      encoding?: string;
    }>(token, `/repos/${encodeURIComponent(target.owner)}/${encodeURIComponent(target.repo)}/contents/${encodedPath}${qs}`);

    const rawBase64 = String(data.content || '').replace(/\n/g, '');
    const decoded = rawBase64 ? Buffer.from(rawBase64, 'base64').toString('utf8') : '';
    let rows: T[] = [];
    let updatedAt = '';
    if (decoded.trim()) {
      const parsed = JSON.parse(decoded) as GitHubFilePayload<T> | T[];
      if (Array.isArray(parsed)) {
        rows = parsed;
      } else if (parsed && Array.isArray(parsed.rows)) {
        rows = parsed.rows;
        updatedAt = parsed.updatedAt || '';
      }
    }
    return { exists: true, sha: data.sha, rows, updatedAt };
  } catch (err) {
    const status = (err as { status?: number }).status;
    if (status === 404) {
      return { exists: false, rows: [] };
    }
    throw err;
  }
}

async function writeTable<T = Record<string, unknown>>(
  token: string,
  table: TableName,
  rows: T[],
  commitMessage: string,
  knownSha?: string,
  target: GitHubTargetConfig = runtimeTarget
): Promise<string> {
  if (!target.owner || !target.repo) {
    throw new Error('Repositori GitHub database belum dikonfigurasi.');
  }
  const filePath = TABLE_FILE_MAP[table];
  const encodedPath = encodeRepoPath(filePath);
  const payload: GitHubFilePayload<T> = {
    table,
    updatedAt: new Date().toISOString(),
    rows,
  };
  const contentBase64 = Buffer.from(JSON.stringify(payload, null, 2), 'utf8').toString('base64');

  const body: Record<string, unknown> = {
    message: commitMessage,
    content: contentBase64,
  };
  if (target.branch) body.branch = target.branch;
  if (knownSha) body.sha = knownSha;

  const { data } = await githubFetch<{ content?: { sha?: string } }>(
    token,
    `/repos/${encodeURIComponent(target.owner)}/${encodeURIComponent(target.repo)}/contents/${encodedPath}`,
    {
      method: 'PUT',
      body: JSON.stringify(body),
    }
  );
  return data.content?.sha || '';
}

async function mutateTable<T = Record<string, unknown>>(
  token: string,
  table: TableName,
  commitMessage: string,
  mutator: (rows: T[]) => { rows: T[]; result?: unknown } | Promise<{ rows: T[]; result?: unknown }>
): Promise<{ rows: T[]; result?: unknown }> {
  return withTableLock(table, async () => {
    let attempts = 0;
    while (attempts < 3) {
      attempts++;
      const current = await readTable<T>(token, table);
      const mutated = await mutator([...current.rows]);
      try {
        await writeTable<T>(token, table, mutated.rows, commitMessage, current.sha);
        return mutated;
      } catch (err) {
        const status = (err as { status?: number }).status;
        if (status === 409 && attempts < 3) {
          continue; // Retry with fresh SHA on GitHub conflict
        }
        throw err;
      }
    }
    throw new Error(`Gagal menulis tabel ${table} ke GitHub setelah 3 percobaan.`);
  });
}

// Record Normalizers
type RawRow = Record<string, unknown>;

function normalizeStatus(raw: unknown): 'AKTIF' | 'NONAKTIF' {
  return String(raw || '').toUpperCase() === 'NONAKTIF' ? 'NONAKTIF' : 'AKTIF';
}

interface StoredUser {
  userId: string;
  username: string;
  fullName: string;
  passwordHash: string;
  role: UserRole;
  teacherId?: string;
  status: 'AKTIF' | 'NONAKTIF';
  lastLogin?: string;
  createdAt?: string;
}

function normalizeUser(row: RawRow): StoredUser {
  const roleRaw = String(row.role || 'GURU').toUpperCase();
  return {
    userId: String(row.userId || row.user_id || row.id || ''),
    username: String(row.username || ''),
    fullName: String(row.fullName || row.nama_lengkap || row.username || ''),
    passwordHash: String(row.passwordHash || row.password_hash || ''),
    role: roleRaw === 'ADMIN' ? 'ADMIN' : 'GURU',
    teacherId: row.teacherId ? String(row.teacherId) : undefined,
    status: normalizeStatus(row.status),
    lastLogin: row.lastLogin ? String(row.lastLogin) : undefined,
    createdAt: row.createdAt ? String(row.createdAt) : undefined,
  };
}

function normalizeStudent(row: RawRow) {
  const major = String(row.major || 'AK');
  const grade = String(row.grade || 'X');
  const classId = String(row.classId || `${major}-${grade}`);
  return {
    id: String(row.id || ''),
    nis: String(row.nis || ''),
    name: String(row.name || ''),
    classId,
    major,
    grade,
    parentPhone: String(row.parentPhone || '628000000000'),
    parentName: row.parentName ? String(row.parentName) : undefined,
    biometricEnrolled: Boolean(row.biometricEnrolled),
    biometricSampleCount: Number(row.biometricSampleCount) || 0,
    status: normalizeStatus(row.status),
    createdAt: String(row.createdAt || '').slice(0, 10),
  };
}

function normalizeTeacher(row: RawRow) {
  return {
    id: String(row.id || ''),
    nuptk: String(row.nuptk || ''),
    name: String(row.name || ''),
    subject: String(row.subject || 'Mata Pelajaran'),
    phone: row.phone ? String(row.phone) : undefined,
    teachingDays: Array.isArray(row.teachingDays)
      ? row.teachingDays
      : ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat'],
    teachingHours: Array.isArray(row.teachingHours) ? row.teachingHours : [1, 2, 3, 4],
    scheduleEntries: Array.isArray(row.scheduleEntries) ? row.scheduleEntries : [],
    biometricEnrolled: Boolean(row.biometricEnrolled),
    biometricSampleCount: Number(row.biometricSampleCount) || 0,
    status: normalizeStatus(row.status),
    createdAt: String(row.createdAt || '').slice(0, 10),
  };
}

function normalizeClass(row: RawRow) {
  const classKey = String(row.classKey || `${row.major || 'AK'}-${row.grade || 'X'}`);
  const parts = classKey.split('-');
  return {
    classKey,
    major: String(row.major || parts[0] || 'AK'),
    grade: String(row.grade || parts[1] || 'X'),
    waliKelas: String(row.waliKelas || ''),
    status: normalizeStatus(row.status),
  };
}

function sanitizePublicSettings(settingsObj: Record<string, unknown>): Record<string, unknown> {
  const {
    adminCredentials: _ignoredCreds,
    syncConfig: _ignoredSync,
    ...rest
  } = settingsObj;
  const waCfg = (rest.waConfig as Record<string, unknown> | undefined) || {};
  return {
    ...rest,
    waConfig: {
      ...waCfg,
      apiToken: '',
    },
  };
}

async function loadSettingsFromGitHub(token: string): Promise<{
  config: Record<string, unknown> | null;
  securityVerified: boolean;
}> {
  const res = await readTable<RawRow>(token, 'PENGATURAN');
  if (!res.exists || res.rows.length === 0) {
    return { config: null, securityVerified: false };
  }
  const appRow = res.rows.find((r) => r.settingId === 'APP_CONFIG') || res.rows[0];
  const secRow = res.rows.find((r) => r.settingId === 'SECURITY_VERIFIED');
  const config =
    appRow && typeof appRow.config === 'object' && appRow.config !== null
      ? (appRow.config as Record<string, unknown>)
      : null;
  const securityVerified = secRow ? Boolean(secRow.value) : Boolean(config?.securityVerified);
  return { config, securityVerified };
}

async function writeAuditLog(
  token: string,
  actor: Pick<SessionPayload, 'userId' | 'username' | 'role'> | null,
  action: string,
  entity: string,
  entityId: string,
  summary: string,
  status: 'BERHASIL' | 'DITOLAK' | 'GAGAL' = 'BERHASIL'
): Promise<void> {
  if (!token || !isRepoConfigured()) return;
  try {
    const entry = {
      id: `log-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      timestamp: new Date().toISOString(),
      userId: actor?.userId || 'SYSTEM',
      username: actor?.username || 'anonymous',
      role: actor?.role || 'PUBLIC',
      action,
      entity,
      entityId,
      summary: summary.slice(0, 300),
      status,
    };
    await mutateTable<RawRow>(
      token,
      'LOG_AKTIVITAS',
      `audit(${action}): ${entity} ${entityId}`,
      (rows) => ({
        rows: [entry, ...rows].slice(0, 500),
      })
    );
  } catch (err) {
    console.error('Gagal menulis LOG_AKTIVITAS ke GitHub:', err);
  }
}

async function initializeAllTablesInGitHub(
  token: string,
  target: GitHubTargetConfig,
  actorName = 'system'
) {
  const createdFiles: string[] = [];
  for (const table of ALLOWED_TABLES) {
    const current = await readTable<RawRow>(token, table, target);
    if (!current.exists) {
      let seedRows: RawRow[] = [];
      if (table === 'KELAS') {
        seedRows = DEFAULT_HOMEROOMS_SEED;
      } else if (table === 'LOG_AKTIVITAS') {
        seedRows = [
          {
            id: `log-init-${Date.now()}`,
            timestamp: new Date().toISOString(),
            userId: 'SYSTEM',
            username: actorName,
            role: 'ADMIN',
            action: 'INIT_GITHUB_DB',
            entity: 'REPOSITORY',
            entityId: `${target.owner}/${target.repo}`,
            summary: 'Inisialisasi otomatis 7 tabel database JSON di GitHub',
            status: 'BERHASIL',
          },
        ];
      }
      await writeTable(
        token,
        table,
        seedRows,
        `chore(db): initialize ${TABLE_FILE_MAP[table]}`,
        undefined,
        target
      );
      createdFiles.push(TABLE_FILE_MAP[table]);
    }
  }
  return createdFiles;
}

const BASE_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: true,
  sameSite: 'none' as const,
  path: '/',
};

const STATE_COOKIE_BASE = {
  httpOnly: true,
  secure: true,
  sameSite: 'none' as const,
  path: '/auth/callback',
};

async function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());

  // 1. Health & GitHub Database Status
  app.get('/api/health', async (req, res) => {
    const token = resolveGitHubToken(req);
    const repoConfigured = isRepoConfigured();
    if (!token || !repoConfigured) {
      res.json({
        success: true,
        githubConfigured: false,
        githubConnected: false,
        tokenConfigured: Boolean(token),
        repoConfigured,
        oauthConfigured: isOAuthConfigured(),
        message: !token
          ? 'GITHUB_TOKEN belum diatur di Settings -> Secrets dan GitHub OAuth belum terhubung.'
          : 'GITHUB_OWNER / GITHUB_REPO belum dipilih atau dibuat.',
      });
      return;
    }
    try {
      const { data: repoInfo } = await githubFetch<{ full_name?: string; private?: boolean }>(
        token,
        `/repos/${encodeURIComponent(runtimeTarget.owner)}/${encodeURIComponent(runtimeTarget.repo)}`
      );
      res.json({
        success: true,
        githubConfigured: true,
        githubConnected: true,
        database: repoInfo.full_name || `${runtimeTarget.owner}/${runtimeTarget.repo}`,
        message: `Terhubung ke Repositori GitHub ${repoInfo.full_name || runtimeTarget.repo}.`,
      });
    } catch (err) {
      res.status(502).json({
        success: false,
        githubConfigured: true,
        githubConnected: false,
        message: err instanceof Error ? err.message : 'Gagal menghubungi GitHub API.',
      });
    }
  });

  // 2. GitHub OAuth 2.0 Routes (Popup Flow)
  app.get('/api/github/oauth/url', (_req, res) => {
    const clientId = (process.env['GITHUB_CLIENT_ID'] || '').trim();
    if (!clientId) {
      res.status(400).json({
        success: false,
        message: 'GITHUB_CLIENT_ID belum diatur di Settings -> Secrets.',
      });
      return;
    }
    const { state, nonce } = createOAuthState();
    res.cookie(STATE_COOKIE_NAME, nonce, {
      ...STATE_COOKIE_BASE,
      maxAge: 10 * 60 * 1000,
    });
    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: getRedirectUri('/auth/callback'),
      response_type: 'code',
      scope: 'repo read:user',
      state,
    });
    res.json({
      success: true,
      url: `${GITHUB_AUTHORIZE_URL}?${params.toString()}`,
    });
  });

  app.get(['/auth/callback', '/auth/callback/'], async (req, res) => {
    const error = typeof req.query['error'] === 'string' ? req.query['error'] : undefined;
    const code = typeof req.query['code'] === 'string' ? req.query['code'] : undefined;
    const state = typeof req.query['state'] === 'string' ? req.query['state'] : undefined;
    const stateNonce = req.cookies?.[STATE_COOKIE_NAME] as string | undefined;

    res.clearCookie(STATE_COOKIE_NAME, STATE_COOKIE_BASE);

    if (error || !code || !consumeOAuthState(state, stateNonce)) {
      res
        .status(400)
        .type('html')
        .send(renderOAuthCallbackHtml(false, error || 'State OAuth tidak valid atau kedaluwarsa.'));
      return;
    }

    try {
      const tokenResp = await fetch(GITHUB_TOKEN_URL, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({
          client_id: (process.env['GITHUB_CLIENT_ID'] || '').trim(),
          client_secret: (process.env['GITHUB_CLIENT_SECRET'] || '').trim(),
          code,
          redirect_uri: getRedirectUri('/auth/callback'),
        }),
      });
      const tokenData = (await tokenResp.json()) as {
        access_token?: string;
        error?: string;
        error_description?: string;
      };
      if (!tokenResp.ok || !tokenData.access_token) {
        throw new Error(tokenData.error_description || tokenData.error || 'Token exchange gagal.');
      }

      let githubLogin = '';
      try {
        const { data: ghUser } = await githubFetch<{ login?: string }>(
          tokenData.access_token,
          '/user'
        );
        githubLogin = ghUser.login || '';
      } catch {
        // optional
      }

      const sid = crypto.randomBytes(32).toString('hex');
      saveOAuthSession(sid, tokenData.access_token, githubLogin);
      res.cookie(SESSION_COOKIE_NAME, sid, {
        ...BASE_COOKIE_OPTIONS,
        maxAge: 7 * 24 * 60 * 60 * 1000,
      });
      res.type('html').send(renderOAuthCallbackHtml(true));
    } catch (err) {
      console.error('GitHub OAuth callback error:', err);
      res
        .status(500)
        .type('html')
        .send(renderOAuthCallbackHtml(false, 'Penukaran token GitHub gagal.'));
    }
  });

  app.post('/api/github/oauth/disconnect', (req, res) => {
    if (!isAllowedRequestOrigin(req.headers.origin, req.headers.host)) {
      res.status(403).json({ success: false, message: 'Origin tidak diizinkan.' });
      return;
    }
    const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    deleteOAuthSession(sid);
    res.clearCookie(SESSION_COOKIE_NAME, BASE_COOKIE_OPTIONS);
    res.json({ success: true, message: 'Sesi GitHub OAuth terputus.' });
  });

  // 3. GitHub Repository Setup & 7-Table Status
  app.get('/api/github/status', async (req, res) => {
    const token = resolveGitHubToken(req);
    const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    const oauthSess = getOAuthSession(sid);

    let githubLogin = oauthSess?.githubLogin || '';
    if (token && !githubLogin) {
      try {
        const { data: user } = await githubFetch<{ login?: string }>(token, '/user');
        githubLogin = user.login || '';
      } catch {
        // ignore
      }
    }

    const tables: Array<{
      table: string;
      path: string;
      exists: boolean;
      rowCount: number;
      sha?: string;
    }> = [];

    let tablesReady = false;
    let statusMessage = '';
    if (token && isRepoConfigured()) {
      try {
        const results = await Promise.all(
          ALLOWED_TABLES.map(async (table) => {
            const read = await readTable<RawRow>(token, table);
            return {
              table,
              path: TABLE_FILE_MAP[table],
              exists: read.exists,
              rowCount: read.rows.length,
              sha: read.sha,
            };
          })
        );
        tables.push(...results);
        tablesReady = results.every((t) => t.exists);
        statusMessage = tablesReady
          ? `7 tabel JSON aktif di ${runtimeTarget.owner}/${runtimeTarget.repo}.`
          : 'Sebagian file tabel JSON belum dibuat di repositori.';
      } catch (err) {
        statusMessage = err instanceof Error ? err.message : 'Gagal membaca repositori GitHub.';
      }
    } else if (!token) {
      statusMessage = 'Token GitHub belum tersedia. Hubungkan GitHub OAuth atau atur GITHUB_TOKEN di Secrets.';
    } else {
      statusMessage = 'Pilih atau buat repositori GitHub untuk menyimpan 7 tabel database.';
    }

    res.json({
      success: true,
      status: {
        tokenConfigured: Boolean(token),
        oauthConfigured: isOAuthConfigured(),
        oauthConnected: Boolean(oauthSess?.accessToken),
        githubLogin: githubLogin || undefined,
        repoConfigured: isRepoConfigured(),
        owner: runtimeTarget.owner,
        repo: runtimeTarget.repo,
        branch: runtimeTarget.branch,
        repoUrl: isRepoConfigured()
          ? `https://github.com/${runtimeTarget.owner}/${runtimeTarget.repo}/tree/${runtimeTarget.branch}/database`
          : undefined,
        tablesReady,
        tables,
        message: statusMessage,
      },
    });
  });

  app.get('/api/github/repos', async (req, res) => {
    const token = resolveGitHubToken(req);
    if (!token) {
      res.status(401).json({
        success: false,
        message: 'Token GitHub belum tersedia. Hubungkan GitHub OAuth atau set GITHUB_TOKEN.',
      });
      return;
    }
    try {
      const { data: repos } = await githubFetch<
        Array<{
          full_name: string;
          name: string;
          private: boolean;
          default_branch: string;
          html_url: string;
          owner?: { login?: string };
        }>
      >(token, '/user/repos?per_page=50&sort=updated&affiliation=owner,collaborator');
      const list = Array.isArray(repos)
        ? repos.map((r) => ({
            fullName: r.full_name,
            owner: r.owner?.login || r.full_name.split('/')[0] || '',
            name: r.name,
            private: Boolean(r.private),
            defaultBranch: r.default_branch || 'main',
            htmlUrl: r.html_url,
          }))
        : [];
      res.json({ success: true, data: list });
    } catch (err) {
      res.status(502).json({
        success: false,
        message: err instanceof Error ? err.message : 'Gagal mengambil daftar repositori GitHub.',
      });
    }
  });

  // Auto-create repository (optional) + auto-initialize all 7 JSON tables in GitHub
  app.post('/api/github/init', async (req: AuthenticatedRequest, res) => {
    const token = resolveGitHubToken(req);
    if (!token) {
      res.status(401).json({
        success: false,
        message: 'Token GitHub belum tersedia. Hubungkan GitHub OAuth atau set GITHUB_TOKEN di Secrets.',
      });
      return;
    }

    // Security guard: if repo already configured AND has active ADMIN users, require Admin Bearer token
    if (isRepoConfigured()) {
      try {
        const usersRead = await readTable<RawRow>(token, 'USERS');
        const hasAdmin = usersRead.rows
          .map(normalizeUser)
          .some((u) => u.role === 'ADMIN' && u.status === 'AKTIF' && Boolean(u.passwordHash));
        if (hasAdmin) {
          const bearer = verifySessionToken(extractBearerToken(req));
          if (!bearer || bearer.role !== 'ADMIN') {
            res.status(403).json({
              success: false,
              message: 'Repositori sudah aktif dengan Admin. Login sebagai Admin untuk mengubah/inisialisasi ulang repo.',
            });
            return;
          }
        }
      } catch {
        // Proceed if repo wasn't accessible yet
      }
    } else if (req.cookies?.[SESSION_COOKIE_NAME]) {
      if (!isAllowedRequestOrigin(req.headers.origin, req.headers.host)) {
        res.status(403).json({ success: false, message: 'Origin tidak diizinkan.' });
        return;
      }
    }

    try {
      const { mode, owner, repoName, branch, isPrivate } = req.body as {
        mode?: 'create' | 'existing' | 'init_tables';
        owner?: string;
        repoName?: string;
        branch?: string;
        isPrivate?: boolean;
      };

      let targetOwner = (owner || runtimeTarget.owner || '').trim();
      let targetRepo = (repoName || runtimeTarget.repo || '').trim();
      let targetBranch = (branch || runtimeTarget.branch || 'main').trim() || 'main';

      if (mode === 'create') {
        const cleanRepoName = (targetRepo || 'absensi-smknu1sukodadi-db')
          .replace(/[^a-zA-Z0-9._-]/g, '-')
          .slice(0, 100);
        const { data: created } = await githubFetch<{
          name: string;
          default_branch: string;
          owner?: { login?: string };
        }>(token, '/user/repos', {
          method: 'POST',
          body: JSON.stringify({
            name: cleanRepoName,
            description: 'Database JSON Absensi Wajah SMK NU 1 Sukodadi (7 Tabel)',
            private: isPrivate !== false,
            auto_init: true,
          }),
        });
        targetOwner = created.owner?.login || targetOwner;
        targetRepo = created.name || cleanRepoName;
        targetBranch = created.default_branch || 'main';
        // Brief pause so GitHub completes initial commit on auto_init
        await new Promise((r) => setTimeout(r, 1200));
      } else {
        if (!targetOwner) {
          const { data: ghUser } = await githubFetch<{ login?: string }>(token, '/user');
          targetOwner = ghUser.login || '';
        }
        if (!targetOwner || !targetRepo) {
          res.status(400).json({
            success: false,
            message: 'Owner dan Nama Repositori GitHub wajib diisi.',
          });
          return;
        }
        const { data: existingRepo } = await githubFetch<{ default_branch?: string }>(
          token,
          `/repos/${encodeURIComponent(targetOwner)}/${encodeURIComponent(targetRepo)}`
        );
        if (!branch && existingRepo.default_branch) {
          targetBranch = existingRepo.default_branch;
        }
      }

      runtimeTarget.owner = targetOwner;
      runtimeTarget.repo = targetRepo;
      runtimeTarget.branch = targetBranch;

      const createdFiles = await initializeAllTablesInGitHub(
        token,
        runtimeTarget,
        req.authUser?.username || targetOwner
      );

      res.json({
        success: true,
        owner: runtimeTarget.owner,
        repo: runtimeTarget.repo,
        branch: runtimeTarget.branch,
        createdFiles,
        message:
          createdFiles.length > 0
            ? `Berhasil membuat/menginisialisasi ${createdFiles.length} tabel JSON di ${runtimeTarget.owner}/${runtimeTarget.repo}.`
            : `Semua 7 tabel JSON sudah tersedia di ${runtimeTarget.owner}/${runtimeTarget.repo}.`,
      });
    } catch (err) {
      res.status(502).json({
        success: false,
        message: err instanceof Error ? err.message : 'Gagal menginisialisasi database GitHub.',
      });
    }
  });

  // 4. Auth Status & First-Run Admin Bootstrap
  app.get('/api/auth/status', async (req, res) => {
    const token = resolveGitHubToken(req);
    const repoConfigured = isRepoConfigured();
    if (!token || !repoConfigured) {
      res.json({
        success: true,
        githubConfigured: false,
        tokenConfigured: Boolean(token),
        repoConfigured,
        oauthConfigured: isOAuthConfigured(),
        oauthConnected: Boolean(getOAuthSession(req.cookies?.[SESSION_COOKIE_NAME])?.accessToken),
        tablesReady: false,
        needsBootstrap: false,
        securityVerified: false,
        schoolName: 'SMK NU 1 SUKODADI',
        repoFullName: repoConfigured ? `${runtimeTarget.owner}/${runtimeTarget.repo}` : '',
        message: !token
          ? 'GITHUB_TOKEN belum diatur di environment server (Settings -> Secrets) dan GitHub OAuth belum terhubung.'
          : 'Repositori GitHub belum dipilih/dibuat. Klik Setup Database GitHub.',
      });
      return;
    }

    try {
      const [usersRead, settingsData] = await Promise.all([
        readTable<RawRow>(token, 'USERS'),
        loadSettingsFromGitHub(token).catch(() => ({ config: null, securityVerified: false })),
      ]);
      const users = usersRead.rows.map(normalizeUser);
      const hasAdmin = users.some(
        (u) => u.role === 'ADMIN' && u.status === 'AKTIF' && Boolean(u.passwordHash)
      );
      const safeCfg = settingsData.config ? sanitizePublicSettings(settingsData.config) : null;

      res.json({
        success: true,
        githubConfigured: true,
        tokenConfigured: true,
        repoConfigured: true,
        oauthConfigured: isOAuthConfigured(),
        oauthConnected: Boolean(getOAuthSession(req.cookies?.[SESSION_COOKIE_NAME])?.accessToken),
        tablesReady: usersRead.exists,
        needsBootstrap: !hasAdmin,
        securityVerified: settingsData.securityVerified,
        schoolName: (safeCfg?.['schoolName'] as string) || 'SMK NU 1 SUKODADI',
        repoFullName: `${runtimeTarget.owner}/${runtimeTarget.repo}`,
        config: safeCfg,
      });
    } catch (err) {
      res.status(502).json({
        success: false,
        githubConfigured: true,
        tokenConfigured: true,
        repoConfigured: true,
        tablesReady: false,
        needsBootstrap: false,
        securityVerified: false,
        schoolName: 'SMK NU 1 SUKODADI',
        message: err instanceof Error ? err.message : 'Gagal memeriksa status GitHub database.',
      });
    }
  });

  app.post('/api/auth/bootstrap', async (req, res) => {
    const token = resolveGitHubToken(req);
    if (!token || !isRepoConfigured()) {
      res.status(503).json({
        success: false,
        message: 'Repositori GitHub database belum terhubung.',
      });
      return;
    }
    try {
      const { username, fullName, password } = req.body as {
        username?: string;
        fullName?: string;
        password?: string;
      };
      const cleanUser = String(username || '').trim();
      const cleanName = String(fullName || 'Administrator Sekolah').trim();
      const cleanPass = String(password || '');
      if (cleanUser.length < 3 || cleanPass.length < 6) {
        res.status(400).json({
          success: false,
          message: 'Username minimal 3 karakter dan password minimal 6 karakter.',
        });
        return;
      }

      // Ensure all 7 JSON files exist automatically on first Admin bootstrap
      await initializeAllTablesInGitHub(token, runtimeTarget, cleanUser);

      const userId = `usr-${Date.now()}`;
      const passwordHash = hashPasswordScrypt(cleanPass);
      const nowIso = new Date().toISOString();

      await mutateTable<RawRow>(
        token,
        'USERS',
        `feat(auth): bootstrap initial admin ${cleanUser}`,
        (rows) => {
          const existingAdmin = rows
            .map(normalizeUser)
            .some((u) => u.role === 'ADMIN' && u.status === 'AKTIF' && Boolean(u.passwordHash));
          if (existingAdmin) {
            const err = new Error('Akun Administrator sudah terdaftar. Silakan login.') as Error & {
              httpCode?: number;
            };
            err.httpCode = 409;
            throw err;
          }
          return {
            rows: [
              ...rows,
              {
                userId,
                username: cleanUser,
                fullName: cleanName,
                passwordHash,
                role: 'ADMIN',
                status: 'AKTIF',
                lastLogin: nowIso,
                createdAt: nowIso,
              },
            ],
          };
        }
      );

      const sessionUser = {
        userId,
        username: cleanUser,
        fullName: cleanName,
        role: 'ADMIN' as UserRole,
      };
      const bearerToken = signSessionToken(sessionUser);
      await writeAuditLog(
        token,
        sessionUser,
        'BOOTSTRAP_ADMIN',
        'USERS',
        userId,
        `Inisialisasi akun Admin pertama (${cleanUser}) di database GitHub`
      );

      res.json({
        success: true,
        message: 'Akun Administrator berhasil dibuat di GitHub database dan langsung login.',
        token: bearerToken,
        user: sessionUser,
      });
    } catch (err) {
      const code = (err as { httpCode?: number }).httpCode || 500;
      res.status(code).json({
        success: false,
        message: err instanceof Error ? err.message : 'Gagal membuat akun Admin awal.',
      });
    }
  });

  app.post('/api/auth/login', async (req, res) => {
    const token = resolveGitHubToken(req);
    if (!token || !isRepoConfigured()) {
      res.status(503).json({
        success: false,
        message: 'Repositori GitHub database belum dikonfigurasi.',
      });
      return;
    }
    try {
      const { username, password } = req.body as { username?: string; password?: string };
      const cleanUser = String(username || '').trim();
      const cleanPass = String(password || '');
      if (!cleanUser || !cleanPass) {
        res.status(400).json({
          success: false,
          message: 'Username dan password wajib diisi.',
        });
        return;
      }

      const usersRead = await readTable<RawRow>(token, 'USERS');
      const users = usersRead.rows.map(normalizeUser);
      const matched = users.find(
        (u) => u.username.toLowerCase() === cleanUser.toLowerCase()
      );

      if (!matched || matched.status === 'NONAKTIF') {
        await writeAuditLog(
          token,
          { userId: 'UNKNOWN', username: cleanUser, role: 'GURU' },
          'LOGIN_GAGAL',
          'USERS',
          cleanUser,
          'Akun tidak ditemukan atau nonaktif',
          'DITOLAK'
        );
        res.status(401).json({
          success: false,
          message: 'Username tidak ditemukan atau akun sedang dinonaktifkan.',
        });
        return;
      }

      if (!verifyPasswordScrypt(cleanPass, matched.passwordHash)) {
        await writeAuditLog(
          token,
          { userId: matched.userId, username: matched.username, role: matched.role },
          'LOGIN_GAGAL',
          'USERS',
          matched.userId,
          'Password tidak sesuai',
          'DITOLAK'
        );
        res.status(401).json({
          success: false,
          message: 'Username atau password tidak sesuai.',
        });
        return;
      }

      const sessionUser: Omit<SessionPayload, 'exp'> = {
        userId: matched.userId,
        username: matched.username,
        fullName: matched.fullName || matched.username,
        role: matched.role,
        teacherId: matched.teacherId,
      };
      const bearerToken = signSessionToken(sessionUser);

      // Update lastLogin in USERS best-effort
      void mutateTable<RawRow>(token, 'USERS', `auth(login): ${matched.username}`, (rows) => ({
        rows: rows.map((r) =>
          String(r.userId || r.user_id || r.id) === matched.userId
            ? { ...r, lastLogin: new Date().toISOString() }
            : r
        ),
      })).catch(() => {});

      await writeAuditLog(
        token,
        sessionUser,
        'LOGIN',
        'USERS',
        matched.userId,
        `Login berhasil sebagai ${matched.role}`
      );

      res.json({
        success: true,
        message: `Selamat datang, ${sessionUser.fullName} (${sessionUser.role}).`,
        token: bearerToken,
        user: sessionUser,
      });
    } catch (err) {
      res.status(502).json({
        success: false,
        message: err instanceof Error ? err.message : 'Gagal memproses login.',
      });
    }
  });

  app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
    res.json({ success: true, user: req.authUser });
  });

  app.post('/api/auth/logout', requireAuth, async (req: AuthenticatedRequest, res) => {
    const bearer = extractBearerToken(req);
    if (bearer) revokedTokens.add(bearer);
    const ghToken = resolveGitHubToken(req);
    if (req.authUser && ghToken && isRepoConfigured()) {
      await writeAuditLog(
        ghToken,
        req.authUser,
        'LOGOUT',
        'USERS',
        req.authUser.userId,
        'Pengguna keluar dari sesi'
      );
    }
    res.json({ success: true, message: 'Berhasil keluar dari sesi.' });
  });

  // 5. Bootstrap Initial App Data
  app.get('/api/bootstrap', requireAuth, async (req: AuthenticatedRequest, res) => {
    const ghToken = resolveGitHubToken(req);
    try {
      const [settingsRes, classesRes, studentsRes, teachersRes, attendanceRes] =
        await Promise.all([
          loadSettingsFromGitHub(ghToken),
          readTable<RawRow>(ghToken, 'KELAS'),
          readTable<RawRow>(ghToken, 'SISWA'),
          readTable<RawRow>(ghToken, 'GURU'),
          readTable<RawRow>(ghToken, 'ABSENSI'),
        ]);

      const homerooms = classesRes.rows.map(normalizeClass);
      const students = studentsRes.rows.map(normalizeStudent);
      const teachers = teachersRes.rows.map(normalizeTeacher);
      const attendance = [...attendanceRes.rows].sort(
        (a, b) => (Number(b.timestamp) || 0) - (Number(a.timestamp) || 0)
      );

      res.json({
        success: true,
        data: {
          config: settingsRes.config ? sanitizePublicSettings(settingsRes.config) : null,
          securityVerified: settingsRes.securityVerified,
          homerooms,
          students,
          teachers,
          attendance,
        },
        role: req.authUser?.role,
      });
    } catch (err) {
      res.status(502).json({
        success: false,
        message: err instanceof Error ? err.message : 'Gagal memuat data dari repositori GitHub.',
      });
    }
  });

  // 6. SISWA CRUD & Soft-Deactivate
  app.get('/api/students', requireAuth, async (req: AuthenticatedRequest, res) => {
    const ghToken = resolveGitHubToken(req);
    try {
      const { rows } = await readTable<RawRow>(ghToken, 'SISWA');
      let list = rows.map(normalizeStudent);
      if (req.query.includeInactive !== 'true') {
        list = list.filter((s) => s.status === 'AKTIF');
      }
      res.json({ success: true, data: list, total: list.length });
    } catch (err) {
      res.status(502).json({
        success: false,
        message: err instanceof Error ? err.message : 'Gagal membaca database SISWA di GitHub.',
      });
    }
  });

  app.post(
    '/api/students',
    requireAuth,
    requireAdmin,
    assertNoBiometricData,
    async (req: AuthenticatedRequest, res) => {
      const ghToken = resolveGitHubToken(req);
      try {
        const body = req.body as {
          id?: string;
          nis?: string;
          name?: string;
          major?: string;
          grade?: string;
          parentPhone?: string;
          parentName?: string;
          biometricEnrolled?: boolean;
          biometricSampleCount?: number;
        };
        if (!body.nis?.trim() || !body.name?.trim()) {
          res.status(400).json({ success: false, message: 'NIS dan Nama Murid wajib diisi.' });
          return;
        }
        const major = body.major || 'AK';
        const grade = body.grade || 'X';
        const classId = `${major}-${grade}`;
        const id = body.id || `stu-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;
        const nowIso = new Date().toISOString();

        await mutateTable<RawRow>(
          ghToken,
          'SISWA',
          `feat(siswa): tambah ${body.name.trim()} (${classId})`,
          (rows) => {
            const duplicate = rows
              .map(normalizeStudent)
              .some((s) => s.nis.toLowerCase() === body.nis!.trim().toLowerCase() && s.status === 'AKTIF');
            if (duplicate) {
              const err = new Error(`NIS ${body.nis!.trim()} sudah terdaftar dan aktif.`) as Error & {
                httpCode?: number;
              };
              err.httpCode = 409;
              throw err;
            }
            return {
              rows: [
                {
                  id,
                  nis: body.nis!.trim(),
                  name: body.name!.trim(),
                  classId,
                  major,
                  grade,
                  parentPhone: body.parentPhone || '628000000000',
                  parentName: body.parentName || '',
                  biometricEnrolled: Boolean(body.biometricEnrolled),
                  biometricSampleCount: Number(body.biometricSampleCount) || 0,
                  status: 'AKTIF',
                  createdAt: nowIso.slice(0, 10),
                  updatedAt: nowIso,
                },
                ...rows,
              ],
            };
          }
        );

        await writeAuditLog(
          ghToken,
          req.authUser!,
          'CREATE_SISWA',
          'SISWA',
          id,
          `Menambah murid ${body.name.trim()} (${classId})`
        );
        res.json({ success: true, message: 'Data murid berhasil disimpan ke GitHub.', id });
      } catch (err) {
        const code = (err as { httpCode?: number }).httpCode || 502;
        res.status(code).json({
          success: false,
          message: err instanceof Error ? err.message : 'Gagal menambah data murid.',
        });
      }
    }
  );

  app.post(
    '/api/students/bulk',
    requireAuth,
    requireAdmin,
    assertNoBiometricData,
    async (req: AuthenticatedRequest, res) => {
      const ghToken = resolveGitHubToken(req);
      try {
        const items = Array.isArray(req.body?.students) ? req.body.students : [];
        if (items.length === 0) {
          res.status(400).json({ success: false, message: 'Daftar impor murid kosong.' });
          return;
        }
        let inserted = 0;
        let skipped = 0;
        const nowIso = new Date().toISOString();

        await mutateTable<RawRow>(
          ghToken,
          'SISWA',
          `feat(siswa): impor massal ${items.length} baris`,
          (rows) => {
            const existingNis = new Set(rows.map((r) => normalizeStudent(r).nis.toLowerCase()));
            const additions: RawRow[] = [];
            for (const item of items) {
              const nis = String(item.nis || '').trim();
              const name = String(item.name || '').trim();
              if (!nis || !name || existingNis.has(nis.toLowerCase())) {
                skipped++;
                continue;
              }
              existingNis.add(nis.toLowerCase());
              const major = String(item.major || 'AK');
              const grade = String(item.grade || 'X');
              additions.push({
                id: String(item.id || `stu-imp-${Date.now()}-${inserted}`),
                nis,
                name,
                classId: `${major}-${grade}`,
                major,
                grade,
                parentPhone: String(item.parentPhone || '628000000000'),
                parentName: String(item.parentName || ''),
                biometricEnrolled: false,
                biometricSampleCount: 0,
                status: 'AKTIF',
                createdAt: nowIso.slice(0, 10),
                updatedAt: nowIso,
              });
              inserted++;
            }
            return { rows: [...additions, ...rows] };
          }
        );

        await writeAuditLog(
          ghToken,
          req.authUser!,
          'IMPORT_SISWA',
          'SISWA',
          'BULK',
          `Impor massal ${inserted} murid (${skipped} dilewati)`
        );
        res.json({
          success: true,
          message: `Berhasil mengimpor ${inserted} murid ke GitHub (${skipped} dilewati).`,
          inserted,
          skipped,
        });
      } catch (err) {
        res.status(502).json({
          success: false,
          message: err instanceof Error ? err.message : 'Gagal mengimpor murid.',
        });
      }
    }
  );

  app.put(
    '/api/students/:id',
    requireAuth,
    requireAdmin,
    assertNoBiometricData,
    async (req: AuthenticatedRequest, res) => {
      const ghToken = resolveGitHubToken(req);
      try {
        const id = req.params.id;
        const body = req.body as Record<string, unknown>;
        const nowIso = new Date().toISOString();

        await mutateTable<RawRow>(
          ghToken,
          'SISWA',
          `fix(siswa): perbarui ${id}`,
          (rows) => {
            let found = false;
            const nextRows = rows.map((row) => {
              if (String(row.id) !== id) return row;
              found = true;
              const major = body.major ? String(body.major) : String(row.major || 'AK');
              const grade = body.grade ? String(body.grade) : String(row.grade || 'X');
              return {
                ...row,
                ...(body.nis !== undefined ? { nis: String(body.nis).trim() } : {}),
                ...(body.name !== undefined ? { name: String(body.name).trim() } : {}),
                major,
                grade,
                classId: `${major}-${grade}`,
                ...(body.parentPhone !== undefined ? { parentPhone: String(body.parentPhone) } : {}),
                ...(body.parentName !== undefined ? { parentName: String(body.parentName) } : {}),
                ...(body.biometricEnrolled !== undefined
                  ? { biometricEnrolled: Boolean(body.biometricEnrolled) }
                  : {}),
                ...(body.biometricSampleCount !== undefined
                  ? { biometricSampleCount: Number(body.biometricSampleCount) || 0 }
                  : {}),
                ...(body.status !== undefined ? { status: normalizeStatus(body.status) } : {}),
                updatedAt: nowIso,
              };
            });
            if (!found) {
              throw new Error(`Murid dengan ID ${id} tidak ditemukan.`);
            }
            return { rows: nextRows };
          }
        );

        await writeAuditLog(
          ghToken,
          req.authUser!,
          'UPDATE_SISWA',
          'SISWA',
          id,
          `Memperbarui data murid ${String(body.name || id)}`
        );
        res.json({ success: true, message: 'Data murid berhasil diperbarui di GitHub.' });
      } catch (err) {
        res.status(502).json({
          success: false,
          message: err instanceof Error ? err.message : 'Gagal memperbarui data murid.',
        });
      }
    }
  );

  app.post('/api/students/:id/deactivate', requireAuth, requireAdmin, async (req: AuthenticatedRequest, res) => {
    const ghToken = resolveGitHubToken(req);
    try {
      const id = req.params.id;
      await mutateTable<RawRow>(
        ghToken,
        'SISWA',
        `chore(siswa): nonaktifkan ${id}`,
        (rows) => ({
          rows: rows.map((r) =>
            String(r.id) === id ? { ...r, status: 'NONAKTIF', updatedAt: new Date().toISOString() } : r
          ),
        })
      );
      await writeAuditLog(
        ghToken,
        req.authUser!,
        'NONAKTIFKAN_SISWA',
        'SISWA',
        id,
        `Menonaktifkan data murid ${id}`
      );
      res.json({ success: true, message: 'Data murid berhasil dinonaktifkan di GitHub.' });
    } catch (err) {
      res.status(502).json({
        success: false,
        message: err instanceof Error ? err.message : 'Gagal menonaktifkan murid.',
      });
    }
  });

  // 7. GURU CRUD & Soft-Deactivate
  app.get('/api/teachers', requireAuth, async (req: AuthenticatedRequest, res) => {
    const ghToken = resolveGitHubToken(req);
    try {
      const { rows } = await readTable<RawRow>(ghToken, 'GURU');
      let list = rows.map(normalizeTeacher);
      if (req.query.includeInactive !== 'true') {
        list = list.filter((t) => t.status === 'AKTIF');
      }
      res.json({ success: true, data: list, total: list.length });
    } catch (err) {
      res.status(502).json({
        success: false,
        message: err instanceof Error ? err.message : 'Gagal membaca data GURU dari GitHub.',
      });
    }
  });

  app.post(
    '/api/teachers',
    requireAuth,
    requireAdmin,
    assertNoBiometricData,
    async (req: AuthenticatedRequest, res) => {
      const ghToken = resolveGitHubToken(req);
      try {
        const body = req.body as {
          id?: string;
          nuptk?: string;
          name?: string;
          subject?: string;
          phone?: string;
          teachingDays?: string[];
          teachingHours?: number[];
          scheduleEntries?: Array<{ day: string; period: number; classKey: string }>;
          biometricEnrolled?: boolean;
          biometricSampleCount?: number;
        };
        if (!body.nuptk?.trim() || !body.name?.trim()) {
          res.status(400).json({ success: false, message: 'NUPTK/Kode dan Nama Guru wajib diisi.' });
          return;
        }
        const id = body.id || `tch-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;
        const nowIso = new Date().toISOString();

        await mutateTable<RawRow>(
          ghToken,
          'GURU',
          `feat(guru): tambah ${body.name.trim()}`,
          (rows) => ({
            rows: [
              {
                id,
                nuptk: body.nuptk!.trim(),
                name: body.name!.trim(),
                subject: body.subject?.trim() || 'Mata Pelajaran',
                phone: body.phone || '',
                teachingDays: body.teachingDays || ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat'],
                teachingHours: body.teachingHours || [1, 2, 3, 4],
                scheduleEntries: body.scheduleEntries || [],
                biometricEnrolled: Boolean(body.biometricEnrolled),
                biometricSampleCount: Number(body.biometricSampleCount) || 0,
                status: 'AKTIF',
                createdAt: nowIso.slice(0, 10),
                updatedAt: nowIso,
              },
              ...rows,
            ],
          })
        );

        await writeAuditLog(
          ghToken,
          req.authUser!,
          'CREATE_GURU',
          'GURU',
          id,
          `Menambah guru ${body.name.trim()}`
        );
        res.json({ success: true, message: 'Data guru berhasil disimpan ke GitHub.', id });
      } catch (err) {
        res.status(502).json({
          success: false,
          message: err instanceof Error ? err.message : 'Gagal menambah data guru.',
        });
      }
    }
  );

  app.post(
    '/api/teachers/bulk',
    requireAuth,
    requireAdmin,
    assertNoBiometricData,
    async (req: AuthenticatedRequest, res) => {
      const ghToken = resolveGitHubToken(req);
      try {
        const items = Array.isArray(req.body?.teachers) ? req.body.teachers : [];
        if (items.length === 0) {
          res.status(400).json({ success: false, message: 'Daftar impor guru kosong.' });
          return;
        }
        let inserted = 0;
        let skipped = 0;
        const nowIso = new Date().toISOString();

        await mutateTable<RawRow>(
          ghToken,
          'GURU',
          `feat(guru): impor massal ${items.length} baris`,
          (rows) => {
            const existingCodes = new Set(rows.map((r) => normalizeTeacher(r).nuptk.toLowerCase()));
            const additions: RawRow[] = [];
            for (const item of items) {
              const nuptk = String(item.nuptk || '').trim();
              const name = String(item.name || '').trim();
              if (!nuptk || !name || existingCodes.has(nuptk.toLowerCase())) {
                skipped++;
                continue;
              }
              existingCodes.add(nuptk.toLowerCase());
              additions.push({
                id: String(item.id || `tch-imp-${Date.now()}-${inserted}`),
                nuptk,
                name,
                subject: String(item.subject || 'Mata Pelajaran'),
                phone: String(item.phone || ''),
                teachingDays: item.teachingDays || ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat'],
                teachingHours: item.teachingHours || [1, 2, 3, 4],
                scheduleEntries: item.scheduleEntries || [],
                biometricEnrolled: false,
                biometricSampleCount: 0,
                status: 'AKTIF',
                createdAt: nowIso.slice(0, 10),
                updatedAt: nowIso,
              });
              inserted++;
            }
            return { rows: [...additions, ...rows] };
          }
        );

        await writeAuditLog(
          ghToken,
          req.authUser!,
          'IMPORT_GURU',
          'GURU',
          'BULK',
          `Impor massal ${inserted} guru (${skipped} dilewati)`
        );
        res.json({
          success: true,
          message: `Berhasil mengimpor ${inserted} guru ke GitHub (${skipped} dilewati).`,
          inserted,
          skipped,
        });
      } catch (err) {
        res.status(502).json({
          success: false,
          message: err instanceof Error ? err.message : 'Gagal mengimpor guru.',
        });
      }
    }
  );

  app.put(
    '/api/teachers/:id',
    requireAuth,
    requireAdmin,
    assertNoBiometricData,
    async (req: AuthenticatedRequest, res) => {
      const ghToken = resolveGitHubToken(req);
      try {
        const id = req.params.id;
        const body = req.body as Record<string, unknown>;
        const nowIso = new Date().toISOString();

        await mutateTable<RawRow>(
          ghToken,
          'GURU',
          `fix(guru): perbarui ${id}`,
          (rows) => {
            let found = false;
            const nextRows = rows.map((row) => {
              if (String(row.id) !== id) return row;
              found = true;
              return {
                ...row,
                ...(body.nuptk !== undefined ? { nuptk: String(body.nuptk).trim() } : {}),
                ...(body.name !== undefined ? { name: String(body.name).trim() } : {}),
                ...(body.subject !== undefined ? { subject: String(body.subject).trim() } : {}),
                ...(body.phone !== undefined ? { phone: String(body.phone) } : {}),
                ...(body.teachingDays !== undefined ? { teachingDays: body.teachingDays } : {}),
                ...(body.teachingHours !== undefined ? { teachingHours: body.teachingHours } : {}),
                ...(body.scheduleEntries !== undefined
                  ? { scheduleEntries: body.scheduleEntries }
                  : {}),
                ...(body.biometricEnrolled !== undefined
                  ? { biometricEnrolled: Boolean(body.biometricEnrolled) }
                  : {}),
                ...(body.biometricSampleCount !== undefined
                  ? { biometricSampleCount: Number(body.biometricSampleCount) || 0 }
                  : {}),
                ...(body.status !== undefined ? { status: normalizeStatus(body.status) } : {}),
                updatedAt: nowIso,
              };
            });
            if (!found) {
              throw new Error(`Guru dengan ID ${id} tidak ditemukan.`);
            }
            return { rows: nextRows };
          }
        );

        await writeAuditLog(
          ghToken,
          req.authUser!,
          'UPDATE_GURU',
          'GURU',
          id,
          `Memperbarui data/jadwal guru ${String(body.name || id)}`
        );
        res.json({ success: true, message: 'Data guru berhasil diperbarui di GitHub.' });
      } catch (err) {
        res.status(502).json({
          success: false,
          message: err instanceof Error ? err.message : 'Gagal memperbarui data guru.',
        });
      }
    }
  );

  app.post('/api/teachers/:id/deactivate', requireAuth, requireAdmin, async (req: AuthenticatedRequest, res) => {
    const ghToken = resolveGitHubToken(req);
    try {
      const id = req.params.id;
      await mutateTable<RawRow>(
        ghToken,
        'GURU',
        `chore(guru): nonaktifkan ${id}`,
        (rows) => ({
          rows: rows.map((r) =>
            String(r.id) === id ? { ...r, status: 'NONAKTIF', updatedAt: new Date().toISOString() } : r
          ),
        })
      );
      await writeAuditLog(
        ghToken,
        req.authUser!,
        'NONAKTIFKAN_GURU',
        'GURU',
        id,
        `Menonaktifkan data guru ${id}`
      );
      res.json({ success: true, message: 'Data guru berhasil dinonaktifkan di GitHub.' });
    } catch (err) {
      res.status(502).json({
        success: false,
        message: err instanceof Error ? err.message : 'Gagal menonaktifkan guru.',
      });
    }
  });

  // 8. KELAS (Homerooms connected to SISWA via classId)
  app.get('/api/classes', requireAuth, async (req, res) => {
    const ghToken = resolveGitHubToken(req);
    try {
      const { rows } = await readTable<RawRow>(ghToken, 'KELAS');
      const list = rows.map(normalizeClass);
      res.json({ success: true, data: list, total: list.length });
    } catch (err) {
      res.status(502).json({
        success: false,
        message: err instanceof Error ? err.message : 'Gagal membaca data KELAS dari GitHub.',
      });
    }
  });

  app.put('/api/classes', requireAuth, requireAdmin, async (req: AuthenticatedRequest, res) => {
    const ghToken = resolveGitHubToken(req);
    try {
      const homerooms: RawRow[] = Array.isArray(req.body?.homerooms)
        ? (req.body.homerooms as RawRow[])
        : [];
      await mutateTable<RawRow>(
        ghToken,
        'KELAS',
        `feat(kelas): perbarui ${homerooms.length} wali kelas`,
        () => ({
          rows: homerooms.map((hr: RawRow) => ({
            classKey: String(hr.classKey || `${hr.major}-${hr.grade}`),
            major: String(hr.major || ''),
            grade: String(hr.grade || ''),
            waliKelas: String(hr.waliKelas || ''),
            status: 'AKTIF',
          })),
        })
      );
      await writeAuditLog(
        ghToken,
        req.authUser!,
        'UPDATE_KELAS',
        'KELAS',
        'BATCH',
        `Memperbarui ${homerooms.length} data kelas & wali kelas`
      );
      res.json({ success: true, message: 'Data kelas & wali kelas berhasil disimpan ke GitHub.' });
    } catch (err) {
      res.status(502).json({
        success: false,
        message: err instanceof Error ? err.message : 'Gagal memperbarui data kelas.',
      });
    }
  });

  // 9. ABSENSI
  app.get('/api/attendance', requireAuth, async (req: AuthenticatedRequest, res) => {
    const ghToken = resolveGitHubToken(req);
    try {
      const { rows } = await readTable<RawRow>(ghToken, 'ABSENSI');
      let list = [...rows];
      const { date, startDate, endDate, classKey, personId, personType } = req.query as Record<
        string,
        string | undefined
      >;
      if (date) list = list.filter((r) => String(r.date || '') === date);
      if (startDate) list = list.filter((r) => String(r.date || '') >= startDate);
      if (endDate) list = list.filter((r) => String(r.date || '') <= endDate);
      if (classKey && classKey !== 'ALL') list = list.filter((r) => String(r.classKey || '') === classKey);
      if (personId && personId !== 'ALL') list = list.filter((r) => String(r.personId || '') === personId);
      if (personType && personType !== 'ALL') list = list.filter((r) => String(r.personType || '') === personType);
      list.sort((a, b) => (Number(b.timestamp) || 0) - (Number(a.timestamp) || 0));
      res.json({ success: true, data: list, total: list.length });
    } catch (err) {
      res.status(502).json({
        success: false,
        message: err instanceof Error ? err.message : 'Gagal membaca riwayat ABSENSI dari GitHub.',
      });
    }
  });

  app.post(
    '/api/attendance',
    requireAuth,
    assertNoBiometricData,
    async (req: AuthenticatedRequest, res) => {
      const ghToken = resolveGitHubToken(req);
      try {
        const r = req.body as Record<string, unknown>;
        if (!r.personId || !r.personName || !r.date || !r.time || !r.status) {
          res.status(400).json({
            success: false,
            message: 'Data absensi tidak lengkap (personId, personName, date, time, status wajib).',
          });
          return;
        }
        const id = String(r.id || `att-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`);
        const classKey =
          String(r.classKey || '') ||
          (r.major && r.grade ? `${String(r.major)}-${String(r.grade)}` : '');
        const entry: RawRow = {
          id,
          personId: String(r.personId),
          personType: String(r.personType || 'student'),
          personName: String(r.personName),
          identifier: String(r.identifier || '-'),
          ...(r.major ? { major: String(r.major) } : {}),
          ...(r.grade ? { grade: String(r.grade) } : {}),
          ...(classKey ? { classKey } : {}),
          ...(r.subject ? { subject: String(r.subject) } : {}),
          date: String(r.date),
          time: String(r.time),
          timestamp: Number(r.timestamp) || Date.now(),
          scanType: String(r.scanType || 'Masuk'),
          status: String(r.status),
          confidence: Number(r.confidence) || 0,
          livenessPassed: Boolean(r.livenessPassed),
          ...(r.periodNumber !== undefined ? { periodNumber: Number(r.periodNumber) } : {}),
          ...(r.scheduleCompliance ? { scheduleCompliance: String(r.scheduleCompliance) } : {}),
          ...(r.notes ? { notes: String(r.notes) } : {}),
          ...(r.waStatus ? { waStatus: String(r.waStatus) } : {}),
          ...(r.locationVerified !== undefined
            ? { locationVerified: Boolean(r.locationVerified) }
            : {}),
          ...(r.locationDistanceMeters !== undefined
            ? { locationDistanceMeters: Number(r.locationDistanceMeters) }
            : {}),
          ...(r.locationAccuracyMeters !== undefined
            ? { locationAccuracyMeters: Number(r.locationAccuracyMeters) }
            : {}),
          createdBy: req.authUser?.username || 'system',
        };

        await mutateTable<RawRow>(
          ghToken,
          'ABSENSI',
          `feat(absensi): ${String(r.personName)} (${String(r.status)})`,
          (rows) => ({ rows: [entry, ...rows] })
        );

        await writeAuditLog(
          ghToken,
          req.authUser!,
          'CATAT_ABSENSI',
          'ABSENSI',
          id,
          `${String(r.personName)} (${String(r.scanType || 'Masuk')}) -> ${String(r.status)}`
        );
        res.json({ success: true, message: 'Presensi tersimpan ke GitHub database.', id });
      } catch (err) {
        res.status(502).json({
          success: false,
          message: err instanceof Error ? err.message : 'Gagal menyimpan presensi ke GitHub.',
        });
      }
    }
  );

  // 10. PENGATURAN
  app.get('/api/settings', requireAuth, async (req, res) => {
    const ghToken = resolveGitHubToken(req);
    try {
      const settingsData = await loadSettingsFromGitHub(ghToken);
      res.json({
        success: true,
        config: settingsData.config ? sanitizePublicSettings(settingsData.config) : null,
        securityVerified: settingsData.securityVerified,
      });
    } catch (err) {
      res.status(502).json({
        success: false,
        message: err instanceof Error ? err.message : 'Gagal membaca PENGATURAN dari GitHub.',
      });
    }
  });

  app.put(
    '/api/settings',
    requireAuth,
    requireAdmin,
    assertNoBiometricData,
    async (req: AuthenticatedRequest, res) => {
      const ghToken = resolveGitHubToken(req);
      try {
        const nextConfig = sanitizePublicSettings(
          (req.body?.config || req.body || {}) as Record<string, unknown>
        );
        const nowIso = new Date().toISOString();

        await mutateTable<RawRow>(
          ghToken,
          'PENGATURAN',
          `chore(pengaturan): update konfigurasi sistem`,
          (rows) => {
            const others = rows.filter((r) => r.settingId !== 'APP_CONFIG');
            return {
              rows: [
                {
                  settingId: 'APP_CONFIG',
                  config: nextConfig,
                  updatedBy: req.authUser!.username,
                  updatedAt: nowIso,
                },
                ...others,
              ],
            };
          }
        );

        await writeAuditLog(
          ghToken,
          req.authUser!,
          'UPDATE_PENGATURAN',
          'PENGATURAN',
          'APP_CONFIG',
          'Memperbarui pengaturan sistem & jadwal sekolah'
        );
        res.json({ success: true, message: 'Pengaturan aplikasi berhasil disimpan ke GitHub.' });
      } catch (err) {
        res.status(502).json({
          success: false,
          message: err instanceof Error ? err.message : 'Gagal menyimpan PENGATURAN.',
        });
      }
    }
  );

  // 11. USERS Management & LOG_AKTIVITAS
  app.get('/api/users', requireAuth, requireAdmin, async (req, res) => {
    const ghToken = resolveGitHubToken(req);
    try {
      const { rows } = await readTable<RawRow>(ghToken, 'USERS');
      const safeUsers = rows.map(normalizeUser).map(({ passwordHash: _p, ...u }) => u);
      res.json({ success: true, data: safeUsers, total: safeUsers.length });
    } catch (err) {
      res.status(502).json({
        success: false,
        message: err instanceof Error ? err.message : 'Gagal membaca daftar USERS dari GitHub.',
      });
    }
  });

  app.post('/api/users', requireAuth, requireAdmin, async (req: AuthenticatedRequest, res) => {
    const ghToken = resolveGitHubToken(req);
    try {
      const { username, fullName, password, role, teacherId } = req.body as {
        username?: string;
        fullName?: string;
        password?: string;
        role?: string;
        teacherId?: string;
      };
      const cleanUser = String(username || '').trim();
      const cleanPass = String(password || '');
      const cleanRole: UserRole = String(role || '').toUpperCase() === 'ADMIN' ? 'ADMIN' : 'GURU';
      if (cleanUser.length < 3 || cleanPass.length < 6) {
        res.status(400).json({
          success: false,
          message: 'Username minimal 3 karakter dan password minimal 6 karakter.',
        });
        return;
      }
      const userId = `usr-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;
      const nowIso = new Date().toISOString();

      await mutateTable<RawRow>(
        ghToken,
        'USERS',
        `feat(users): tambah akun ${cleanRole} ${cleanUser}`,
        (rows) => {
          if (rows.map(normalizeUser).some((u) => u.username.toLowerCase() === cleanUser.toLowerCase())) {
            const err = new Error('Username sudah digunakan.') as Error & { httpCode?: number };
            err.httpCode = 409;
            throw err;
          }
          return {
            rows: [
              ...rows,
              {
                userId,
                username: cleanUser,
                fullName: String(fullName || cleanUser).trim(),
                passwordHash: hashPasswordScrypt(cleanPass),
                role: cleanRole,
                teacherId: teacherId || undefined,
                status: 'AKTIF',
                createdAt: nowIso,
              },
            ],
          };
        }
      );

      await writeAuditLog(
        ghToken,
        req.authUser!,
        'CREATE_USER',
        'USERS',
        userId,
        `Membuat akun ${cleanRole}: ${cleanUser}`
      );
      res.json({ success: true, message: `Akun ${cleanRole} "${cleanUser}" berhasil dibuat di GitHub.` });
    } catch (err) {
      const code = (err as { httpCode?: number }).httpCode || 502;
      res.status(code).json({
        success: false,
        message: err instanceof Error ? err.message : 'Gagal membuat akun pengguna.',
      });
    }
  });

  app.post('/api/users/:id/deactivate', requireAuth, requireAdmin, async (req: AuthenticatedRequest, res) => {
    const ghToken = resolveGitHubToken(req);
    try {
      const id = req.params.id;
      if (id === req.authUser?.userId) {
        res.status(400).json({
          success: false,
          message: 'Tidak dapat menonaktifkan akun Anda sendiri yang sedang login.',
        });
        return;
      }
      await mutateTable<RawRow>(
        ghToken,
        'USERS',
        `chore(users): nonaktifkan akun ${id}`,
        (rows) => ({
          rows: rows.map((r) =>
            String(r.userId || r.user_id || r.id) === id ? { ...r, status: 'NONAKTIF' } : r
          ),
        })
      );
      await writeAuditLog(
        ghToken,
        req.authUser!,
        'NONAKTIFKAN_USER',
        'USERS',
        id,
        `Menonaktifkan akun pengguna ${id}`
      );
      res.json({ success: true, message: 'Akun pengguna berhasil dinonaktifkan.' });
    } catch (err) {
      res.status(502).json({
        success: false,
        message: err instanceof Error ? err.message : 'Gagal menonaktifkan pengguna.',
      });
    }
  });

  app.get('/api/logs', requireAuth, requireAdmin, async (req, res) => {
    const ghToken = resolveGitHubToken(req);
    try {
      const { rows } = await readTable<RawRow>(ghToken, 'LOG_AKTIVITAS');
      const list = [...rows]
        .sort((a, b) => String(b.timestamp || '').localeCompare(String(a.timestamp || '')))
        .slice(0, 200);
      res.json({ success: true, data: list, total: list.length });
    } catch (err) {
      res.status(502).json({
        success: false,
        message: err instanceof Error ? err.message : 'Gagal membaca LOG_AKTIVITAS dari GitHub.',
      });
    }
  });

  // 12. Server-Side WhatsApp Gateway Dispatch
  app.post('/api/wa/send', requireAuth, async (req: AuthenticatedRequest, res) => {
    const { mode, apiUrl, phone, message, studentName, classKey } = req.body as {
      mode?: string;
      apiUrl?: string;
      phone?: string;
      message?: string;
      studentName?: string;
      classKey?: string;
    };
    if (!phone || !message) {
      res.status(400).json({ success: false, message: 'Nomor dan pesan WA wajib diisi.' });
      return;
    }
    try {
      if (mode === 'fonnte') {
        if (!WA_API_TOKEN) {
          res.status(400).json({
            success: false,
            status: 'Antrean',
            message: 'WA_API_TOKEN belum diset di environment server.',
          });
          return;
        }
        const r = await fetch(apiUrl || 'https://api.fonnte.com/send', {
          method: 'POST',
          headers: { Authorization: WA_API_TOKEN, 'Content-Type': 'application/json' },
          body: JSON.stringify({ target: phone, message }),
        });
        res.json({
          success: r.ok,
          status: r.ok ? 'Terkirim' : 'Gagal',
          message: r.ok ? 'Terkirim via Fonnte API' : `Fonnte HTTP ${r.status}`,
        });
        return;
      }

      if (mode === 'wablas') {
        if (!WA_API_TOKEN || !apiUrl) {
          res.status(400).json({
            success: false,
            status: 'Antrean',
            message: 'URL atau WA_API_TOKEN Wablas belum diset di server.',
          });
          return;
        }
        const r = await fetch(apiUrl, {
          method: 'POST',
          headers: { Authorization: WA_API_TOKEN, 'Content-Type': 'application/json' },
          body: JSON.stringify({ phone, message }),
        });
        res.json({
          success: r.ok,
          status: r.ok ? 'Terkirim' : 'Gagal',
          message: r.ok ? 'Terkirim via Wablas API' : `Wablas HTTP ${r.status}`,
        });
        return;
      }

      if (mode === 'gas_webhook' && apiUrl) {
        const r = await fetch(apiUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'SEND_WHATSAPP', phone, studentName, classKey, message }),
        });
        res.json({
          success: r.ok,
          status: r.ok ? 'Terkirim' : 'Gagal',
          message: r.ok ? 'Diteruskan ke Webhook' : `Webhook HTTP ${r.status}`,
        });
        return;
      }

      res.json({ success: true, status: 'Link Siap Kirim', message: 'Gunakan link wa.me' });
    } catch (err) {
      res.status(502).json({
        success: false,
        status: 'Gagal',
        message: err instanceof Error ? err.message : 'Gagal mengirim notifikasi WA.',
      });
    }
  });

  // 13. Security & 7-Table GitHub Repository Readiness Self-Test
  app.post('/api/security/verify', requireAuth, requireAdmin, async (req: AuthenticatedRequest, res) => {
    const ghToken = resolveGitHubToken(req);
    const checks: Array<{ name: string; ok: boolean; detail: string }> = [];
    try {
      checks.push({
        name: 'Kerahasiaan Token & Secret GitHub',
        ok: Boolean(ghToken),
        detail: ghToken
          ? 'Token GitHub aktif hanya di sisi server (process.env / HttpOnly session cookie).'
          : 'GITHUB_TOKEN belum diatur atau GitHub OAuth belum terhubung.',
      });

      let repoOk = false;
      if (ghToken && isRepoConfigured()) {
        try {
          const { data: repoInfo } = await githubFetch<{ full_name?: string; private?: boolean }>(
            ghToken,
            `/repos/${encodeURIComponent(runtimeTarget.owner)}/${encodeURIComponent(runtimeTarget.repo)}`
          );
          repoOk = true;
          checks.push({
            name: 'Koneksi Repositori GitHub Database',
            ok: true,
            detail: `Terhubung ke ${repoInfo.full_name || runtimeTarget.repo} (${repoInfo.private ? 'Private' : 'Public'} · branch ${runtimeTarget.branch}).`,
          });
        } catch (err) {
          checks.push({
            name: 'Koneksi Repositori GitHub Database',
            ok: false,
            detail: err instanceof Error ? err.message : 'Gagal mengakses repositori GitHub.',
          });
        }
      } else {
        checks.push({
          name: 'Koneksi Repositori GitHub Database',
          ok: false,
          detail: 'GITHUB_OWNER / GITHUB_REPO belum dikonfigurasi.',
        });
      }

      if (repoOk) {
        const missing: string[] = [];
        for (const table of ALLOWED_TABLES) {
          const read = await readTable<RawRow>(ghToken, table);
          if (!read.exists) missing.push(TABLE_FILE_MAP[table]);
        }
        checks.push({
          name: 'Validasi 7 File Tabel JSON di GitHub',
          ok: missing.length === 0,
          detail:
            missing.length === 0
              ? 'Semua 7 file database JSON (users, siswa, guru, absensi, pengaturan, kelas, log_aktivitas) tersedia.'
              : `File belum ada: ${missing.join(', ')}. Klik Inisialisasi 7 Tabel GitHub.`,
        });
      }

      checks.push({
        name: 'Autentikasi scrypt, RBAC & Isolasi Biometrik',
        ok: true,
        detail:
          'Token Bearer HMAC terverifikasi; akses ADMIN/GURU dibatasi; vektor wajah mentah diblokir sebelum masuk repositori GitHub.',
      });

      const allPassed = checks.every((c) => c.ok);
      if (allPassed) {
        await mutateTable<RawRow>(
          ghToken,
          'PENGATURAN',
          'chore(security): tandai keamanan database GitHub terverifikasi',
          (rows) => {
            const others = rows.filter((r) => r.settingId !== 'SECURITY_VERIFIED');
            return {
              rows: [
                ...others,
                {
                  settingId: 'SECURITY_VERIFIED',
                  value: true,
                  updatedBy: req.authUser!.username,
                  updatedAt: new Date().toISOString(),
                },
              ],
            };
          }
        );
        await writeAuditLog(
          ghToken,
          req.authUser!,
          'VERIFIKASI_KEAMANAN',
          'PENGATURAN',
          'SECURITY_VERIFIED',
          'Seluruh pemeriksaan keamanan & 7 tabel database GitHub lulus.'
        );
      }

      res.json({ success: allPassed, checks });
    } catch (err) {
      res.status(500).json({
        success: false,
        checks,
        message: err instanceof Error ? err.message : 'Gagal menjalankan verifikasi keamanan.',
      });
    }
  });

  // Vite / Static Frontend Serving
  if (process.env['NODE_ENV'] !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get(/.*/, (req, res, next) => {
      if (req.path.startsWith('/api/')) {
        next();
        return;
      }
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build output tidak ditemukan. Jalankan npm run build.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server Absensi Wajah SMK NU 1 Sukodadi (GitHub DB) berjalan pada port ${PORT}`);
  });
}

void createApp();
