import { leadPhoneKey, normalizeLeadLanguage } from './leadLanguages';
import { normalizeLeadState } from './leadStates';

/* Works out what each column of an uploaded lead file holds, from its heading or, when there is none, from the data itself. */
export const LEAD_FIELDS = [
  { key: 'name', label: 'Name', need: true, match: /^(client|customer|lead|full|contact|person|investor)?s?names?$/ },
  { key: 'phone', label: 'Mobile number', need: true, match: /^(client|customer|lead|registered)?(phone|mobile|contact|cell|whatsapp)(number|num|no|phone|1)?$/ },
  { key: 'language', label: 'Language', match: /^(preferred|lead|spoken)?lang(uage)?$/ }, { key: 'state', label: 'State', match: /^(state|region)(name)?$/ },
  { key: 'city', label: 'City', match: /^(city|location|town|district)(name)?$/ }, { key: 'email', label: 'Email', match: /^e?mail(id|address)?$/ },
  { key: 'source', label: 'Source', match: /^(lead)?(source|vendor|campaign)$/ }, { key: 'description', label: 'Notes', match: /^(description|notes?|remarks?|comments?)$/ },
] as const;
export type ColumnMap = Record<string, number>;
const plain = (h: string) => h.toLowerCase().replace(/[^a-z0-9]/g, '');
export const isLeadPhone = (v: string) => /^[6-9]\d{9}$/.test(leadPhoneKey(v));
const headings = (row: string[]) => LEAD_FIELDS.filter(f => row.some(c => f.match.test(plain(c)))).length;

/** The row holding the column names, or -1 when the file starts straight with leads. */
export function headingRow(grid: string[][]) {
  for (let i = 0; i < Math.min(grid.length, 10); i++) {
    const row = grid[i]; if (row.some(isLeadPhone)) break;
    if (headings(row) >= 2 || (headings(row) === 1 && row.filter(Boolean).length > 1)) return i;
  }
  // No known names: a first row without a mobile number, above rows that have one, is still a heading.
  return grid.length > 1 && grid[0].some(Boolean) && grid.slice(1, 6).some(r => r.some(isLeadPhone)) ? 0 : -1;
}
export function detectColumns(head: string[], rows: string[][]): ColumnMap {
  const map: ColumnMap = Object.fromEntries(LEAD_FIELDS.map(f => [f.key, head.findIndex(h => f.match.test(plain(h)))]));
  const some = rows.slice(0, 500); const width = Math.max(head.length, ...some.map(r => r.length));
  const columns = Array.from({ length: width }, (_, i) => some.map(r => r[i] ?? '').filter(Boolean));
  const free = (i: number) => !Object.values(map).includes(i); const share = (i: number, test: (v: string) => boolean) => columns[i].length ? columns[i].filter(test).length / columns[i].length : 0;
  const find = (key: string, test: (v: string) => boolean, least: number) => { if (map[key] >= 0) return; let best = -1, top = least; columns.forEach((_, i) => { const n = free(i) ? share(i, test) : 0; if (n > top || (n === top && best < 0 && n > 0)) { best = i; top = n; } }); map[key] = best; };
  find('phone', isLeadPhone, .5); find('email', v => /^\S+@\S+\.\S+$/.test(v), .5); find('language', v => !!normalizeLeadLanguage(v), .5); find('state', v => !!normalizeLeadState(v), .5);
  const words = (v: string) => /\p{L}{2}/u.test(v) && !/[\d@/]/.test(v) && v.length <= 60; const spread = (i: number) => new Set(columns[i].map(v => v.toLowerCase())).size / (columns[i].length || 1);
  // Names differ from row to row. Cities repeat, and a column with one value throughout, such as the country, is neither.
  if (map.name < 0) map.name = columns.findIndex((c, i) => free(i) && c.length > 0 && share(i, words) > .7 && (spread(i) > .6 || c.length < 4));
  if (map.city < 0) map.city = columns.findIndex((c, i) => free(i) && c.length > 9 && share(i, words) > .7 && new Set(c).size > 1 && spread(i) < .95);
  return map;
}
/** Identity numbers have no use in a sales lead, so an import never keeps them. */
export const isIdentityNumber = (v: string) => /^[A-Z]{5}\d{4}[A-Z]$/i.test(v.replace(/\s/g, '')) || (!isLeadPhone(v) && /^\d{12}$/.test(v.replace(/[\s-]/g, '')));
