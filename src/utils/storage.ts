import { AppData } from '../types';
import { createInitialSeedData } from '../data/defaults';

// Catatan: Database utama menggunakan Repositori GitHub (7 tabel JSON) melalui backend /api/* (githubApi.ts).
// Modul ini hanya menyediakan state awal kosong & fitur ekspor backup JSON.

export function loadAppData(): AppData {
  return createInitialSeedData();
}

export function resetAppData(): AppData {
  return createInitialSeedData();
}

export function exportBackupJson(data: AppData): void {
  const sanitized: AppData = {
    ...data,
    config: {
      ...data.config,
      waConfig: { ...data.config.waConfig, apiToken: '' },
      syncConfig: { gasUrl: '', apiKey: '', lastSyncedAt: data.config.syncConfig.lastSyncedAt },
    },
  };
  const blob = new Blob([JSON.stringify(sanitized, null, 2)], {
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
