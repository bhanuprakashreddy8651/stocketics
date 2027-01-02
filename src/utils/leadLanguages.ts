/** The languages people can choose, in the order they are shown. */
export const leadLanguages = ['Telugu', 'Tamil', 'Hindi', 'Kannada', 'Malayalam'];
const priorityByName = new Map(leadLanguages.map((language, index) => [language.toLowerCase(), index]));

export function compareLeadLanguages(first: string, second: string) {
  return (priorityByName.get(first.trim().toLowerCase()) ?? leadLanguages.length)
    - (priorityByName.get(second.trim().toLowerCase()) ?? leadLanguages.length)
    || first.localeCompare(second);
}

/** Every language an uploaded file may name, so a lead is never saved under the wrong one. */
const knownLanguages = [
  'Assamese', 'Bengali', 'Bodo', 'Dogri', 'English', 'Gujarati', 'Hindi', 'Kannada',
  'Kashmiri', 'Konkani', 'Maithili', 'Malayalam', 'Manipuri', 'Marathi', 'Nepali',
  'Odia', 'Punjabi', 'Sanskrit', 'Santali', 'Sindhi', 'Tamil', 'Telugu', 'Urdu',
];

/** The five languages and the leads without one, with all others counted together so the total stays right. */
export function groupLanguages<T extends { name: string; n: number }>(rows: T[], join: (a: T, b: T) => T): T[] {
  const shown = rows.filter(r => r.name === 'Not set' || leadLanguages.includes(r.name)); const rest = rows.filter(r => !shown.includes(r));
  return rest.length ? [...shown, { ...rest.reduce(join), name: 'Other languages' }] : shown;
}

const aliases: Record<string, string> = {
    as: 'Assamese', bn: 'Bengali', bangla: 'Bengali', en: 'English', eng: 'English',
    telgu: 'Telugu', telegu: 'Telugu', thelugu: 'Telugu', tamizh: 'Tamil', thamil: 'Tamil', hindhi: 'Hindi', kanada: 'Kannada', kannad: 'Kannada', malyalam: 'Malayalam', malayalm: 'Malayalam', malayali: 'Malayalam',
    gu: 'Gujarati', hi: 'Hindi', hin: 'Hindi', kn: 'Kannada', kan: 'Kannada', 'ಕನ್ನಡ': 'Kannada',
    ml: 'Malayalam', mal: 'Malayalam', 'മലയാളം': 'Malayalam', mr: 'Marathi',
    or: 'Odia', oriya: 'Odia', pa: 'Punjabi', ta: 'Tamil', tam: 'Tamil', 'தமிழ்': 'Tamil',
    te: 'Telugu', tel: 'Telugu', 'తెలుగు': 'Telugu', ur: 'Urdu', 'हिंदी': 'Hindi', 'हिन्दी': 'Hindi',
};

export function normalizeLeadLanguage(value: string) {
  const name = value.trim().toLowerCase().replace(/\s+(?:only|speaking|language)$/, '');
  return Object.hasOwn(aliases, name) ? aliases[name]
    : knownLanguages.find(language => language.toLowerCase() === name) ?? '';
}
