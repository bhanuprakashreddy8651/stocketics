import type { ActiveClientRecordDetailed } from '../types';

/** Clients whose package ends within this many days count as "expiring". */
export const EXPIRING_WINDOW_DAYS = 7;

/** Days until a package end date (negative once expired); null when the date cannot be read. */
export function daysUntilExpiry(endDate: string | undefined, now = new Date()): number | null {
  if (!endDate) return null;
  let expiry: Date;
  if (endDate.includes('/')) {
    // DD/MM/YYYY
    const [day, month, year] = endDate.split('/');
    expiry = new Date(`${year}-${month}-${day}`);
  } else {
    expiry = new Date(endDate);
  }
  if (Number.isNaN(expiry.getTime())) return null;
  return Math.ceil((expiry.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
}

export function isExpiringSoon(days: number | null): boolean {
  return days !== null && days >= 0 && days <= EXPIRING_WINDOW_DAYS;
}

/** The employee responsible for a client's renewal. */
export function clientOwner(client: Pick<ActiveClientRecordDetailed, 'ownerName' | 'generatorName'>): string {
  return client.ownerName?.trim() || client.generatorName?.trim() || 'Unassigned';
}

export function countExpiringClients(clients: ActiveClientRecordDetailed[], now = new Date()): number {
  return clients.filter(client => isExpiringSoon(daysUntilExpiry(client.endDate, now))).length;
}
