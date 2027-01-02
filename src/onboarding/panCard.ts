// Finds the details in the text read from a PAN card, in the new layout (with labels) and the old one (without).
export type PanField = 'client_name' | 'father_name' | 'dob' | 'pan';
export type PanDetails = Partial<Record<PanField, string>>;
/** What was read, and which of it the caller should compare with the card. */
export interface PanReading { details: PanDetails; unsure: PanField[] }

const NOT_A_NAME = /INCOME|INCOM|\bTAX\b|DEPART|GOVT|GOVER|INDIA|PERMANENT|ACCOUNT|NUMBER|\bCARD\b|SIGNATURE|\bDATE\b|BIRTH|FATHER|\bNAME\b|\bMALE\b|\bDOB\b|\bYEAR\b|AUTHORITY|IDENTIFICATION|\bOF\b/;
const LETTER: Record<string, string> = { 0: 'O', 1: 'I', 2: 'Z', 5: 'S', 6: 'G', 8: 'B' };
const DIGIT: Record<string, string> = { O: '0', Q: '0', D: '0', I: '1', L: '1', Z: '2', S: '5', G: '6', B: '8' };

/** Names on the card are in capitals. Small letters around them are specks that were read as text. */
function nameIn(line: string): string | undefined {
  if (/\d{2,}/.test(line) || NOT_A_NAME.test(line.toUpperCase())) return;
  const words = line.replace(/[^A-Za-z.' ]/g, ' ').split(/\s+/).filter(w => /^[A-Z][A-Z.']*$/.test(w)).map(w => w.replace(/^[.']+|[.']+$/g, ''));
  const text = words.filter(Boolean).join(' ');
  return words.some(w => w.length >= 3) && text.length >= 4 && text.length <= 60 ? text : undefined;
}
function panIn(text: string): { pan: string; exact: boolean } | undefined {
  const upper = text.toUpperCase(); const exact = upper.match(/(?<![A-Z0-9])[A-Z]{3}[ABCFGHJLPT][A-Z]\d{4}[A-Z](?![A-Z0-9])/); if (exact) return { pan: exact[0], exact: true };
  // Five letters, four digits, one letter: a 0 among the letters can only be an O, and so on.
  for (const line of upper.split('\n')) for (const m of [...line.matchAll(/(?<![A-Z0-9])[A-Z0-9]{10}(?![A-Z0-9])/g), ...line.replace(/[^A-Z0-9]/g, '').matchAll(/^[A-Z0-9]{10}$/g)]) {
    const fixed = [...m[0]].map((c, i) => i < 5 || i === 9 ? LETTER[c] ?? c : DIGIT[c] ?? c).join('');
    if ((m[0].match(/\d/g) ?? []).length >= 2 && /^[A-Z]{3}[ABCFGHJLPT][A-Z]\d{4}[A-Z]$/.test(fixed)) return { pan: fixed, exact: false };
  }
}
function birthIn(text: string, year: number): { iso: string; index: number } | undefined {
  for (const m of text.matchAll(/(?<!\d)(\d{2})\s?[/.\-|]\s?(\d{2})\s?[/.\-|]\s?((?:19|20)\d{2})(?!\d)/g)) {
    const iso = `${m[3]}-${m[2]}-${m[1]}`; const d = new Date(`${iso}T00:00:00Z`);
    // The card also carries its print date, which is never old enough to be a birth date.
    if (!Number.isNaN(d.getTime()) && d.toISOString().startsWith(iso) && year - Number(m[3]) >= 18 && year - Number(m[3]) <= 110) return { iso, index: m.index };
  }
}
export function readPanText(raw: string, year = new Date().getFullYear()): PanReading {
  const text = raw.replace(/\r/g, ''); const lines = text.split('\n').map(l => l.trim()).filter(Boolean); const details: PanDetails = {}; const unsure: PanField[] = [];
  const number = panIn(text); if (number) { details.pan = number.pan; if (!number.exact) unsure.push('pan'); }
  const birth = birthIn(text, year); if (birth) details.dob = birth.iso;
  const father = lines.findIndex(l => /fath|ather.?s/i.test(l)); const label = lines.findIndex((l, i) => i !== father && /\bname\b/i.test(l) && !/fath|ather/i.test(l));
  const below = (at: number, stop: number) => at < 0 ? undefined : lines.slice(at + 1, Math.min(at + 4, stop < 0 ? lines.length : stop)).map(nameIn).find(Boolean);
  details.client_name = below(label, father > label ? father : -1); details.father_name = below(father, -1);
  if (label < 0 && father < 0) {
    // The old card has no labels: the name, then the father's name, then the birth date.
    const until = birth ? text.slice(0, birth.index).split('\n').map(l => l.trim()).filter(Boolean).length : 0;
    const names = lines.slice(0, until).map(nameIn).filter((n): n is string => !!n).slice(-2);
    if (names.length === 2) { [details.client_name, details.father_name] = names; unsure.push('client_name', 'father_name'); }
  }
  // A single letter in front can be an initial or a speck on the card, so the caller should look.
  for (const k of ['client_name', 'father_name'] as const) if (/^[A-Z] /.test(details[k] ?? '') && !unsure.includes(k)) unsure.push(k);
  // The fifth letter of a person's PAN is the first letter of their surname.
  if (details.pan?.[3] === 'P' && details.client_name && !unsure.includes('client_name') && !details.client_name.split(' ').some(w => w[0] === details.pan![4])) unsure.push('client_name', ...(unsure.includes('pan') ? [] : ['pan' as const]));
  for (const k of Object.keys(details) as PanField[]) if (!details[k]) delete details[k];
  return { details, unsure: unsure.filter(k => details[k]) };
}
/** Adds what a second look found. A sure reading replaces an unsure one. */
export function joinReadings(a: PanReading, b: PanReading): PanReading {
  const details = { ...a.details }; let unsure = [...a.unsure];
  for (const k of Object.keys(b.details) as PanField[]) if (!details[k] || (unsure.includes(k) && !b.unsure.includes(k))) { details[k] = b.details[k]; unsure = unsure.filter(u => u !== k); if (b.unsure.includes(k)) unsure.push(k); }
  return { details, unsure };
}
export const PAN_FIELDS: PanField[] = ['client_name', 'father_name', 'dob', 'pan'];
