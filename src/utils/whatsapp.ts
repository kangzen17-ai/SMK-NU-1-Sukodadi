import { getMajorName } from '../data/defaults';
import { AttendanceRecord, SchoolConfig, Student, WhatsAppLog } from '../types';

export function normalizeWaPhone(raw: string): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('0')) {
    return '62' + digits.slice(1);
  }
  if (digits.startsWith('8')) {
    return '62' + digits;
  }
  return digits;
}

export function buildWaMessage(
  template: string,
  student: Student,
  record: AttendanceRecord,
  waliKelas: string,
  schoolName: string
): string {
  const komli = getMajorName(student.major);
  const kelas = `${student.grade} ${student.major}`;
  return template
    .replace(/\{nama\}/g, student.name)
    .replace(/\{nis\}/g, student.nis)
    .replace(/\{kelas\}/g, kelas)
    .replace(/\{komli\}/g, komli)
    .replace(/\{wali_kelas\}/g, waliKelas || '-')
    .replace(/\{jenis\}/g, record.scanType)
    .replace(/\{tanggal\}/g, record.date)
    .replace(/\{waktu\}/g, record.time)
    .replace(/\{status\}/g, record.status)
    .replace(/\{sekolah\}/g, schoolName);
}

export function buildWaLink(phone: string, message: string): string {
  const normalized = normalizeWaPhone(phone);
  return `https://wa.me/${normalized}?text=${encodeURIComponent(message)}`;
}

export async function dispatchWhatsAppNotification(
  student: Student,
  record: AttendanceRecord,
  waliKelas: string,
  config: SchoolConfig
): Promise<WhatsAppLog> {
  const normalizedPhone = normalizeWaPhone(student.parentPhone);
  const message = buildWaMessage(
    config.waConfig.template,
    student,
    record,
    waliKelas,
    config.schoolName
  );
  const waLink = buildWaLink(normalizedPhone, message);
  const timestamp = `${record.date} ${record.time}`;
  const baseLog: WhatsAppLog = {
    id: `wa-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    attendanceId: record.id,
    studentId: student.id,
    studentName: student.name,
    classKey: `${student.major}-${student.grade}`,
    parentPhone: normalizedPhone,
    message,
    gatewayMode: config.waConfig.mode,
    status: 'Link Siap Kirim',
    timestamp,
    waLink,
  };

  if (!normalizedPhone || normalizedPhone.length < 10) {
    return {
      ...baseLog,
      status: 'Gagal',
      responseDetail: 'Nomor WhatsApp Wali Murid tidak valid',
    };
  }

  if (config.waConfig.mode === 'direct_link' || !config.waConfig.autoSend) {
    return {
      ...baseLog,
      status: config.waConfig.autoSend ? 'Link Siap Kirim' : 'Antrean',
      responseDetail: 'Siap dikirim via tautan WhatsApp (wa.me)',
    };
  }

  // Gateway API dispatch (Fonnte / Wablas / Google Apps Script Webhook)
  try {
    if (config.waConfig.mode === 'fonnte') {
      if (!config.waConfig.apiToken) {
        return {
          ...baseLog,
          status: 'Antrean',
          responseDetail: 'Token API Fonnte belum diisi — gunakan link wa.me',
        };
      }
      const res = await fetch(config.waConfig.apiUrl || 'https://api.fonnte.com/send', {
        method: 'POST',
        headers: {
          Authorization: config.waConfig.apiToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          target: normalizedPhone,
          message,
        }),
      });
      if (res.ok) {
        return { ...baseLog, status: 'Terkirim', responseDetail: 'Terkirim via Fonnte API' };
      }
      return { ...baseLog, status: 'Gagal', responseDetail: `Fonnte HTTP ${res.status}` };
    }

    if (config.waConfig.mode === 'wablas') {
      if (!config.waConfig.apiToken || !config.waConfig.apiUrl) {
        return {
          ...baseLog,
          status: 'Antrean',
          responseDetail: 'URL / Token Wablas belum diisi',
        };
      }
      const res = await fetch(config.waConfig.apiUrl, {
        method: 'POST',
        headers: {
          Authorization: config.waConfig.apiToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          phone: normalizedPhone,
          message,
        }),
      });
      if (res.ok) {
        return { ...baseLog, status: 'Terkirim', responseDetail: 'Terkirim via Wablas API' };
      }
      return { ...baseLog, status: 'Gagal', responseDetail: `Wablas HTTP ${res.status}` };
    }

    if (config.waConfig.mode === 'gas_webhook') {
      const targetUrl = config.waConfig.apiUrl || config.syncConfig.gasUrl;
      if (!targetUrl) {
        return {
          ...baseLog,
          status: 'Antrean',
          responseDetail: 'URL Webhook GAS / REST API belum diisi',
        };
      }
      const res = await fetch(targetUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'SEND_WHATSAPP',
          phone: normalizedPhone,
          studentName: student.name,
          classKey: `${student.major}-${student.grade}`,
          message,
        }),
      });
      if (res.ok) {
        return { ...baseLog, status: 'Terkirim', responseDetail: 'Diteruskan ke GAS / REST Webhook' };
      }
      return { ...baseLog, status: 'Gagal', responseDetail: `Webhook HTTP ${res.status}` };
    }
  } catch (err) {
    return {
      ...baseLog,
      status: 'Gagal',
      responseDetail: err instanceof Error ? err.message : 'Koneksi gateway gagal',
    };
  }

  return baseLog;
}
