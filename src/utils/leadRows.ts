import { isIdentityNumber, LEAD_FIELDS, type ColumnMap } from './leadColumns';
import { cityLanguage, languageIn, languageInTitle, scriptLanguage, stateIn } from './leadPlaces';
import { leadLanguageForState } from './leadStates';

export interface SheetRow { at: number; cells: string[] }
export interface LeadSheet { name: string; head: string[]; named: boolean; rows: SheetRow[] }
export type Problem = '' | 'Wrong number' | 'Repeated in file' | 'Already in CRM';
export interface FoundLead { id: string; sheet: number; at: number; cells: string[]; name: string; phone: string; others: string[]; language: string; from: string; state: string; city: string; email: string; source: string; description: string; problem: Problem }

/** Every Indian mobile number in a cell, however it was typed: with +91, 0, spaces, a second number, or as Excel's 9.19E+11. */
export function mobileNumbers(cell: string): string[] {
  let text = cell.trim(); if (/^\d(\.\d{9,})?e\+?\d{1,2}$/i.test(text)) text = String(Math.round(Number(text)));
  text = text.replace(/\.0+$/, '').replace(/[().]/g, ' ');
  return [...new Set([...text.matchAll(/(?<!\d)(?:\+?0{0,2}91[\s-]*|0)?([6-9](?:[\s-]*\d){9})(?!\d)/g)].map(m => m[1].replace(/\D/g, '')))];
}
const plain = (h: string) => h.toLowerCase().replace(/[^a-z0-9]/g, '');
const PHONE = /phone|mobile|contact|cell|whatsapp|alternate|altno|altnum/;

const NOT_PHONE = /account|acct|accno|aadha|uid|pan|pin|amount|invest|income|id$|ref|code|date/;

/** Reads every row of every sheet. No row is left out: each one is a lead to add, or carries the reason it cannot be. */
export function readLeads(file: string, sheets: LeadSheet[], maps: ColumnMap[], defaults: { language: string; source: string }, known?: Set<string>): FoundLead[] {
  const seen = new Set<string>(); const fileLanguage = languageInTitle(file);
  return sheets.flatMap((sheet, s) => {
    const map = maps[s]; if (!(map.phone >= 0)) return [];
    const title = languageInTitle(sheet.name) || fileLanguage; const last = sheet.named ? sheet.head.findIndex(h => /^(last|sur|family)name$/.test(plain(h))) : -1;
    // Second numbers live in columns such as "Alternate mobile". Without column names, any column may hold one.
    const phones = [map.phone, ...sheet.head.map((_, i) => i).filter(i => i !== map.phone && (!sheet.named || PHONE.test(plain(sheet.head[i]))))];
    const skip = new Set([map.name, map.email, map.source, last, ...(sheet.named ? phones : [map.phone])]);
    return sheet.rows.map(({ at, cells }) => {
      const cell = (k: string) => map[k] >= 0 ? (cells[map[k]] ?? '').trim() : ''; let numbers = [...new Set(phones.flatMap(i => mobileNumbers(cells[i] ?? '')))];
      // Typed in the wrong column: look through the rest of the row, but not where account or identity numbers are kept.
      if (!numbers.length) numbers = [...new Set(cells.flatMap((c, i) => NOT_PHONE.test(plain(sheet.head[i] ?? '')) ? [] : mobileNumbers(c)))]; const phone = numbers[0] ?? '';
      const name = [cell('name'), last >= 0 && last !== map.name ? (cells[last] ?? '').trim() : ''].filter(Boolean).join(' ').replace(/\s+/g, ' ').slice(0, 200) || 'Unnamed lead';
      const rest = cells.filter((c, i) => c && !skip.has(i)); const state = stateIn(cell('state')) || stateIn(cell('city')) || rest.map(stateIn).find(Boolean) || '';
      const ways: [string, () => string | undefined][] = [['Language column', () => languageIn(cell('language'))], ['Letters used', () => scriptLanguage(cells.join(' '))], ['State', () => leadLanguageForState(state)], ['City', () => cityLanguage(cell('city')) || cityLanguage(cell('state')) || rest.map(cityLanguage).find(Boolean)],
        ['Other column', () => rest.filter(c => c.length > 3).map(languageIn).find(Boolean)], ['File or sheet name', () => title], ['Your choice', () => defaults.language]];
      let language = '', from = ''; for (const [way, find] of ways) { language = find() || ''; if (language) { from = way; break; } }
      const problem: Problem = !phone ? 'Wrong number' : seen.has(phone) ? 'Repeated in file' : known?.has(phone) ? 'Already in CRM' : ''; if (phone) seen.add(phone);
      return { id: `${s}:${at}`, sheet: s, at, cells, name, phone, others: numbers.slice(1), language, from, state, city: cell('city'), email: cell('email'), source: cell('source') || defaults.source.trim(), description: cell('description'), problem };
    });
  });
}

export interface RowRange { sheet: number; group: string; from: number; to: number; n: number; parts: [number, number][] }
/** Where in the file the leads to add come from: the first and last row of each language in each sheet, and the unbroken parts between them. */
export function rowRanges(leads: FoundLead[], groupOf: (lead: FoundLead) => string): RowRange[] {
  const all = new Map<string, RowRange>();
  for (const lead of leads) { if (lead.problem) continue; const group = groupOf(lead); const key = `${lead.sheet}:${group}`; const range = all.get(key);
    if (!range) { all.set(key, { sheet: lead.sheet, group, from: lead.at, to: lead.at, n: 1, parts: [[lead.at, lead.at]] }); continue; }
    const last = range.parts[range.parts.length - 1]; if (lead.at === last[1] + 1) last[1] = lead.at; else range.parts.push([lead.at, lead.at]); range.to = lead.at; range.n++; }
  return [...all.values()];
}

/** What the database stores for one row. Rows that cannot be added are sent without their contents, only so the upload record counts them. */
export function uploadRow(lead: FoundLead, sheet: LeadSheet, map: ColumnMap) {
  // Row 1 is kept for column names in the import history, so rows of a file without them move down by one.
  const sourceRow = lead.at + (sheet.named ? 0 : 1);
  if (lead.problem) return { name: lead.name, phone: lead.phone, sourceRow, sourceColumns: [] as { label: string; value: string }[] };
  const label = (h: string, i: number) => { const field = LEAD_FIELDS.find(t => map[t.key] === i); return field && (!sheet.named || !field.match.test(plain(h))) ? field.label : h; };
  const sourceColumns = sheet.head.map((h, i) => ({ label: label(h, i), value: lead.cells[i] ?? '' })).filter(c => !isIdentityNumber(c.value));
  // The state is read from a column called State, so one found elsewhere or misspelled is written there.
  if (lead.state && !sourceColumns.some(c => c.label === 'State' && c.value === lead.state)) { const own = sourceColumns.find(c => plain(c.label) === 'state'); if (own) own.label = 'State in file'; sourceColumns.push({ label: 'State', value: lead.state }); }
  return { name: lead.name, phone: lead.phone, email: lead.email, city: lead.city, source: lead.source, description: [lead.description, lead.others.length && `Other number: ${lead.others.join(', ')}`].filter(Boolean).join('. '), language: lead.language, state: lead.state, service: '', investment: '', leadCode: '', sourceRow, sourceColumns };
}
