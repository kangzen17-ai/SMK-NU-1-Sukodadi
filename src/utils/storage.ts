import { AppData } from '../types';
import { createInitialSeedData, DEFAULT_CONFIG, DEFAULT_HOMEROOMS } from '../data/defaults';

const STORAGE_KEY = 'smknu1sukodadi_absensi_wajah_v2';
const LEGACY_KEY = 'smknu1sukodadi_absensi_wajah_v1';

export function loadAppData(): AppData {
  try {
    if (localStorage.getItem(LEGACY_KEY)) {
      localStorage.removeItem(LEGACY_KEY);
    }
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const seed = createInitialSeedData();
      saveAppData(seed);
      return seed;
    }
    const parsed = JSON.parse(raw) as Partial<AppData>;
    const seed = createInitialSeedData();
    return {
      config: {
        ...DEFAULT_CONFIG,
        ...(parsed.config ?? {}),
        locationConfig: {
          ...DEFAULT_CONFIG.locationConfig,
          ...(parsed.config?.locationConfig ?? {}),
        },
        waConfig: {
          ...DEFAULT_CONFIG.waConfig,
          ...(parsed.config?.waConfig ?? {}),
        },
        syncConfig: {
          ...DEFAULT_CONFIG.syncConfig,
          ...(parsed.config?.syncConfig ?? {}),
        },
        adminCredentials: {
          ...DEFAULT_CONFIG.adminCredentials,
          ...(parsed.config?.adminCredentials ?? {}),
        },
        periodSlots:
          parsed.config?.periodSlots && parsed.config.periodSlots.length === 8
            ? parsed.config.periodSlots
            : DEFAULT_CONFIG.periodSlots,
      },
      homerooms:
        parsed.homerooms && parsed.homerooms.length > 0
          ? parsed.homerooms
          : DEFAULT_HOMEROOMS,
      students: Array.isArray(parsed.students) ? parsed.students : seed.students,
      teachers: Array.isArray(parsed.teachers) ? parsed.teachers : seed.teachers,
      attendance: Array.isArray(parsed.attendance) ? parsed.attendance : seed.attendance,
      waLogs: Array.isArray(parsed.waLogs) ? parsed.waLogs : seed.waLogs,
    };
  } catch {
    const seed = createInitialSeedData();
    return seed;
  }
}

export function saveAppData(data: AppData): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch (err) {
    console.error('Gagal menyimpan ke localStorage:', err);
  }
}

export function resetAppData(): AppData {
  const seed = createInitialSeedData();
  saveAppData(seed);
  return seed;
}

export function exportBackupJson(data: AppData): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], {
    type: 'application/json',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const dateStr = new Date().toISOString().slice(0, 10);
  a.href = url;
  a.download = `backup-absensi-smknu1sukodadi-${dateStr}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

export async function syncToGoogleAppsScript(
  data: AppData
): Promise<{ ok: boolean; message: string }> {
  const url = data.config.syncConfig.gasUrl?.trim();
  if (!url) {
    return {
      ok: false,
      message: 'URL Google Apps Script / REST API belum dikonfigurasi.',
    };
  }
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(data.config.syncConfig.apiKey
          ? { Authorization: `Bearer ${data.config.syncConfig.apiKey}` }
          : {}),
      },
      body: JSON.stringify({
        action: 'SYNC_DATABASE',
        school: data.config.schoolName,
        syncedAt: new Date().toISOString(),
        payload: {
          homerooms: data.homerooms,
          students: data.students.map((s) => ({
            ...s,
            faceSamplesCount: s.faceSamples.length,
            faceSamples: undefined, // ringkas untuk payload spreadsheet
          })),
          teachers: data.teachers.map((t) => ({
            ...t,
            faceSamplesCount: t.faceSamples.length,
            faceSamples: undefined,
          })),
          attendance: data.attendance.slice(0, 500),
          waLogs: data.waLogs.slice(0, 200),
        },
      }),
    });
    if (!response.ok) {
      return {
        ok: false,
        message: `Server merespons status ${response.status}`,
      };
    }
    return {
      ok: true,
      message: 'Sinkronisasi ke Google Apps Script / REST API berhasil.',
    };
  } catch (err) {
    return {
      ok: false,
      message:
        err instanceof Error
          ? `Gagal terhubung: ${err.message}`
          : 'Gagal terhubung ke endpoint sinkronisasi.',
    };
  }
}

export const GOOGLE_APPS_SCRIPT_TEMPLATE = `// Kode Google Apps Script (Web App) - Siap Sambung SMK NU 1 SUKODADI
// 1. Buat Google Spreadsheet baru
// 2. Buka Extensions > Apps Script, tempel kode ini
// 3. Deploy > New Deployment > Web App (Execute as: Me, Who has access: Anyone)

function doPost(e) {
  try {
    var data = JSON.parse(e.postData.contents);
    var ss = SpreadsheetApp.getActiveSpreadsheet();

    if (data.action === 'SYNC_DATABASE') {
      syncSheet(ss, 'Murid', data.payload.students || []);
      syncSheet(ss, 'Guru', data.payload.teachers || []);
      syncSheet(ss, 'Presensi', data.payload.attendance || []);
      syncSheet(ss, 'Log_WA', data.payload.waLogs || []);
      return ContentService.createTextOutput(JSON.stringify({ ok: true, message: 'Synced' }))
        .setMimeType(ContentService.MimeType.JSON);
    }

    if (data.action === 'SEND_WHATSAPP') {
      var logSheet = ss.getSheetByName('Antrean_WA') || ss.insertSheet('Antrean_WA');
      if (logSheet.getLastRow() === 0) {
        logSheet.appendRow(['Timestamp', 'Tujuan', 'Nama', 'Kelas', 'Pesan', 'Status']);
      }
      logSheet.appendRow([new Date(), data.phone, data.studentName, data.classKey, data.message, 'Diterima GAS']);
      return ContentService.createTextOutput(JSON.stringify({ ok: true, status: 'Terkirim' }))
        .setMimeType(ContentService.MimeType.JSON);
    }

    return ContentService.createTextOutput(JSON.stringify({ ok: false, message: 'Unknown action' }))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({ ok: false, error: err.toString() }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}

function syncSheet(ss, name, rows) {
  var sheet = ss.getSheetByName(name) || ss.insertSheet(name);
  sheet.clearContents();
  if (!rows || rows.length === 0) return;
  var headers = Object.keys(rows[0]);
  sheet.appendRow(headers);
  var values = rows.map(function(r) {
    return headers.map(function(h) {
      var v = r[h];
      return typeof v === 'object' ? JSON.stringify(v) : (v === undefined ? '' : v);
    });
  });
  sheet.getRange(2, 1, values.length, headers.length).setValues(values);
}`;
