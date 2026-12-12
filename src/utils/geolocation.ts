import { LocationFenceConfig } from '../types';

export interface GeoReading {
  lat: number;
  lng: number;
  accuracy: number;
  timestamp: number;
}

export interface GeoState {
  reading: GeoReading | null;
  loading: boolean;
  error: string | null;
}

export type LocationGateStatus =
  | 'inside'
  | 'outside'
  | 'waiting'
  | 'denied'
  | 'low_accuracy'
  | 'pin_required'
  | 'admin_bypass'
  | 'disabled';

export interface LocationGateResult {
  allowed: boolean;
  status: LocationGateStatus;
  distanceMeters: number | null;
  accuracyMeters: number | null;
  title: string;
  message: string;
}

const EARTH_RADIUS_METERS = 6371000;

function toRadians(deg: number): number {
  return (deg * Math.PI) / 180;
}

/** Haversine great-circle distance in meters */
export function calculateDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const dLat = toRadians(lat2 - lat1);
  const dLng = toRadians(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRadians(lat1)) *
      Math.cos(toRadians(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(EARTH_RADIUS_METERS * c);
}

export function formatDistance(meters: number | null): string {
  if (meters === null || Number.isNaN(meters)) return '-';
  if (meters < 1000) return `${meters} m`;
  return `${(meters / 1000).toFixed(2).replace('.', ',')} km`;
}

export function mapGeolocationError(err: GeolocationPositionError | Error): string {
  if ('code' in err) {
    if (err.code === 1) {
      return 'Izin lokasi (GPS) ditolak. Aktifkan izin lokasi browser pada perangkat Anda agar dapat melakukan presensi di sekolah.';
    }
    if (err.code === 2) {
      return 'Lokasi GPS tidak tersedia saat ini. Pastikan GPS perangkat dalam keadaan aktif.';
    }
    if (err.code === 3) {
      return 'Waktu pencarian sinyal GPS habis. Tekan "Perbarui Lokasi GPS" di area terbuka.';
    }
  }
  return err.message || 'Gagal membaca lokasi GPS perangkat.';
}

export function requestCurrentPosition(): Promise<GeoReading> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject(new Error('Browser atau perangkat ini tidak mendukung GPS Geolocation.'));
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        resolve({
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
          accuracy: Math.round(pos.coords.accuracy || 0),
          timestamp: pos.timestamp || Date.now(),
        });
      },
      (err) => {
        reject(new Error(mapGeolocationError(err)));
      },
      {
        enableHighAccuracy: true,
        timeout: 12000,
        maximumAge: 5000,
      }
    );
  });
}

export function evaluateLocationGate(
  geo: GeoState,
  config: LocationFenceConfig,
  isAdmin: boolean,
  enteredPin: string,
  schoolName: string
): LocationGateResult {
  if (!config.enabled) {
    return {
      allowed: true,
      status: 'disabled',
      distanceMeters: null,
      accuracyMeters: null,
      title: 'Pembatas Lokasi Nonaktif',
      message: 'Validasi GPS sekolah sedang dimatikan oleh Administrator.',
    };
  }

  const reading = geo.reading;
  const distanceMeters = reading
    ? calculateDistanceMeters(reading.lat, reading.lng, config.schoolLat, config.schoolLng)
    : null;
  const accuracyMeters = reading ? reading.accuracy : null;

  // Check if reading is inside school fence + PIN valid
  const isWithinRadius =
    distanceMeters !== null && distanceMeters <= Math.max(10, config.radiusMeters);
  const isAccuracyOk =
    accuracyMeters !== null && accuracyMeters <= Math.max(20, config.maxAccuracyMeters);
  const isPinValid =
    !config.requireSchoolPin || enteredPin.trim() === config.schoolPin.trim();

  if (reading && isAccuracyOk && isWithinRadius && isPinValid) {
    return {
      allowed: true,
      status: 'inside',
      distanceMeters,
      accuracyMeters,
      title: 'Di Dalam Area Sekolah',
      message: `Jarak ${formatDistance(distanceMeters)} dari titik pusat ${schoolName} (batas ${config.radiusMeters} m · akurasi ±${accuracyMeters} m).`,
    };
  }

  // Allow Admin bypass if configured (so admin can calibrate/test from anywhere)
  if (isAdmin && config.allowAdminBypass) {
    return {
      allowed: true,
      status: 'admin_bypass',
      distanceMeters,
      accuracyMeters,
      title: 'Mode Admin Aktif (Bypass Lokasi)',
      message:
        distanceMeters !== null
          ? `Posisi saat ini ${formatDistance(distanceMeters)} dari titik sekolah. Guru & murid tetap diblokir jika di luar radius ${config.radiusMeters} m.`
          : 'GPS belum aktif, namun Mode Admin diizinkan untuk kalibrasi/pengujian.',
    };
  }

  if (geo.error) {
    return {
      allowed: false,
      status: 'denied',
      distanceMeters,
      accuracyMeters,
      title: 'Akses Lokasi GPS Diperlukan',
      message: geo.error,
    };
  }

  if (!reading || geo.loading) {
    return {
      allowed: false,
      status: 'waiting',
      distanceMeters: null,
      accuracyMeters: null,
      title: 'Mendeteksi Lokasi GPS Sekolah...',
      message: 'Harap tunggu atau izinkan akses GPS browser untuk memverifikasi keberadaan Anda di sekolah.',
    };
  }

  if (!isAccuracyOk) {
    return {
      allowed: false,
      status: 'low_accuracy',
      distanceMeters,
      accuracyMeters,
      title: 'Sinyal GPS Kurang Akurat',
      message: `Akurasi lokasi terbaca ±${accuracyMeters} m (batas maksimal ±${config.maxAccuracyMeters} m). Aktifkan GPS presisi tinggi di ponsel agar tidak terbaca lokasi jaringan rumah.`,
    };
  }

  if (!isWithinRadius && distanceMeters !== null) {
    return {
      allowed: false,
      status: 'outside',
      distanceMeters,
      accuracyMeters,
      title: 'Presensi Ditolak: Di Luar Area Sekolah',
      message: `Lokasi Anda berjarak ${formatDistance(distanceMeters)} dari ${schoolName} (maksimal ${config.radiusMeters} m). Anda tidak dapat absen dari rumah atau lokasi lain.`,
    };
  }

  return {
    allowed: false,
    status: 'pin_required',
    distanceMeters,
    accuracyMeters,
    title: 'Masukkan PIN Terminal Sekolah',
    message: 'Lokasi GPS berada di area sekolah. Masukkan PIN pengaman sekolah untuk membuka kunci scan.',
  };
}
