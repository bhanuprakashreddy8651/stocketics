import type { AttendanceRecord } from '../types';

export const attendanceDate = (now = new Date()): string => now.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
export const attendanceTime = (now = new Date()): string => now.toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });

export function workedSeconds(record: AttendanceRecord, now = Date.now()): number {
  if (record.punchOut) return Math.max(0, Math.round((record.totalHours || 0) * 3600));
  let start = Date.parse(record.workStartedAt || '');
  if (!Number.isFinite(start)) {
    const time = /^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?$/i.exec(record.punchIn || '');
    if (!time || !/^\d{4}-\d{2}-\d{2}$/.test(record.date)) return Math.max(0, Math.round((record.totalHours || 0) * 3600));
    let hour = Number(time[1]);
    if (time[4]) hour = hour % 12 + (time[4].toUpperCase() === 'PM' ? 12 : 0);
    start = Date.parse(`${record.date}T${String(hour).padStart(2, '0')}:${time[2]}:${time[3] || '00'}+05:30`);
  }
  const breakStart = Date.parse(record.breakStartedAt || '');
  const currentBreak = record.isOnBreak && Number.isFinite(breakStart) ? Math.max(0, now - breakStart) / 1000 : 0;
  return Math.max(0, Math.floor((now - start) / 1000 - (record.breakSeconds || 0) - currentBreak));
}
