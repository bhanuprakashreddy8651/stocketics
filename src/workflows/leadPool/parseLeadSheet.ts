import * as XLSX from 'xlsx';
import type { ImportRow } from '../../api/leadPool';

export type LeadColumn = keyof ImportRow;
export const COLUMN_LABELS: Record<LeadColumn, string> = {
  clientName: 'Name', phone: 'Mobile', email: 'Email', city: 'City', language: 'Language', source: 'Source',
  serviceType: 'Service', investmentBracket: 'Investment range', description: 'Notes',
};

// Header words that identify each column. Checked in order; the first match wins.
const MATCHERS: [LeadColumn, (h: string) => boolean][] = [
  ['phone', h => /(mobile|phone|contact|cell|whatsapp|\bmob\b|\btel\b)/.test(h) && !/(pin|zip|postal|area)/.test(h)],
  ['email', h => h.includes('mail')],
  ['language', h => /(language|lang|bhasha|mother tongue)/.test(h)],
  ['clientName', h => /(client|customer|lead|prospect|name)/.test(h) && !/(owner|agent|emp|leader|user|file|source|status|date)/.test(h)],
  ['city', h => /(city|location|state|place|region|district)/.test(h)],
  ['source', h => /(source|campaign|vendor|channel)/.test(h)],
  ['serviceType', h => /(service|segment|product|package)/.test(h)],
  ['investmentBracket', h => /(bracket|capital|investment|budget|range)/.test(h)],
  ['description', h => /(description|remark|comment|note|details)/.test(h)],
];

export interface ParsedSheet {
  rows: ImportRow[];
  columns: Partial<Record<LeadColumn, string>>;
  totalRows: number;
  missingPhone: boolean;
}

const looksLikeMobile = (v: string) => /^(\+?91|0)?[6-9]\d{9}$/.test(v.replace(/[\s\-().]/g, ''));

export async function parseLeadSheet(file: File): Promise<ParsedSheet> {
  const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array' });
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  if (!sheet) throw new Error('The file has no sheets.');
  const raw = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '', raw: false })
    .filter(r => Array.isArray(r) && r.some(c => String(c ?? '').trim() !== ''));
  if (raw.length === 0) throw new Error('The file is empty.');

  const header = raw[0].map(c => String(c ?? '').toLowerCase().trim());
  const hasHeader = header.some(h => MATCHERS.some(([, test]) => test(h)));
  const data = hasHeader ? raw.slice(1) : raw;
  const index: Partial<Record<LeadColumn, number>> = {};
  if (hasHeader) {
    header.forEach((h, i) => {
      const match = MATCHERS.find(([key, test]) => index[key] === undefined && test(h));
      if (match) index[match[0]] = i;
    });
  }
  // No phone header: find the column whose values look like Indian mobile numbers.
  if (index.phone === undefined) {
    const sample = data.slice(0, 20);
    const width = Math.max(...sample.map(r => r.length));
    for (let col = 0; col < width; col++) {
      if (sample.filter(r => looksLikeMobile(String(r[col] ?? ''))).length >= Math.ceil(sample.length * 0.5)) {
        index.phone = col; break;
      }
    }
  }
  if (index.clientName === undefined && index.phone !== 0) index.clientName = 0;

  const columns: Partial<Record<LeadColumn, string>> = {};
  (Object.keys(index) as LeadColumn[]).forEach(key => {
    const i = index[key]!;
    columns[key] = hasHeader ? String(raw[0][i] ?? '').trim() || `Column ${i + 1}` : `Column ${i + 1}`;
  });

  const rows: ImportRow[] = data.map(r => {
    const row: ImportRow = { phone: '' };
    (Object.keys(index) as LeadColumn[]).forEach(key => {
      const value = String(r[index[key]!] ?? '').trim();
      if (value) (row as unknown as Record<string, string>)[key] = value.slice(0, 500);
    });
    return row;
  });
  return { rows, columns, totalRows: rows.length, missingPhone: index.phone === undefined };
}

export function downloadCsv(fileName: string, header: string[], rows: (string | number)[][]) {
  const escape = (v: string | number) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const csv = [header, ...rows].map(r => r.map(escape).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url; link.download = fileName; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
