import { FaceSample } from '../types';

const VAULT_STORAGE_KEY = 'smknu1sukodadi_biometric_device_vault_v1';

type BiometricVaultMap = Record<string, FaceSample[]>;

function readVault(): BiometricVaultMap {
  try {
    const raw = localStorage.getItem(VAULT_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    return parsed as BiometricVaultMap;
  } catch {
    return {};
  }
}

function writeVault(map: BiometricVaultMap): void {
  try {
    localStorage.setItem(VAULT_STORAGE_KEY, JSON.stringify(map));
  } catch (err) {
    console.error('Gagal menyimpan brankas biometrik lokal perangkat:', err);
  }
}

export function getLocalFaceSamples(personId: string): FaceSample[] {
  if (!personId) return [];
  const vault = readVault();
  const samples = vault[personId];
  return Array.isArray(samples) ? samples : [];
}

export function saveLocalFaceSamples(personId: string, samples: FaceSample[]): void {
  if (!personId) return;
  const vault = readVault();
  vault[personId] = samples;
  writeVault(vault);
}

export function removeLocalFaceSamples(personId: string): void {
  if (!personId) return;
  const vault = readVault();
  if (personId in vault) {
    delete vault[personId];
    writeVault(vault);
  }
}
