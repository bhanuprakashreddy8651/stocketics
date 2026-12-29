const priorityLanguages = ['Telugu', 'Tamil', 'Kannada', 'Malayalam', 'Hindi'];
const priorityByName = new Map(priorityLanguages.map((language, index) => [language.toLowerCase(), index]));

export function compareLeadLanguages(first: string, second: string) {
  return (priorityByName.get(first.trim().toLowerCase()) ?? priorityLanguages.length)
    - (priorityByName.get(second.trim().toLowerCase()) ?? priorityLanguages.length)
    || first.localeCompare(second);
}

export const leadLanguages = [
  'Assamese', 'Bengali', 'Bodo', 'Dogri', 'English', 'Gujarati', 'Hindi', 'Kannada',
  'Kashmiri', 'Konkani', 'Maithili', 'Malayalam', 'Manipuri', 'Marathi', 'Nepali',
  'Odia', 'Punjabi', 'Sanskrit', 'Santali', 'Sindhi', 'Tamil', 'Telugu', 'Urdu',
].sort(compareLeadLanguages);

const aliases: Record<string, string> = {
    as: 'Assamese', bn: 'Bengali', bangla: 'Bengali', en: 'English', eng: 'English',
    gu: 'Gujarati', hi: 'Hindi', hin: 'Hindi', kn: 'Kannada', kan: 'Kannada', 'ಕನ್ನಡ': 'Kannada',
    ml: 'Malayalam', mal: 'Malayalam', 'മലയാളം': 'Malayalam', mr: 'Marathi',
    or: 'Odia', oriya: 'Odia', pa: 'Punjabi', ta: 'Tamil', tam: 'Tamil', 'தமிழ்': 'Tamil',
    te: 'Telugu', tel: 'Telugu', 'తెలుగు': 'Telugu', ur: 'Urdu', 'हिंदी': 'Hindi', 'हिन्दी': 'Hindi',
};

export function normalizeLeadLanguage(value: string) {
  const name = value.trim().toLowerCase().replace(/\s+(?:only|speaking|language)$/, '');
  return Object.hasOwn(aliases, name) ? aliases[name]
    : leadLanguages.find(language => language.toLowerCase() === name) ?? '';
}

export function isLeadLanguageHeading(value: string) {
  const name = value.toLowerCase().replace(/[^a-z0-9]/g, '');
  return /language/.test(name) || ['lang', 'preferredlang', 'leadspeech', 'vernacular', 'dialect'].includes(name);
}

export function leadPhoneKey(value: string) {
  return value.replace(/\D/g, '').replace(/^(?:91|0)([6-9]\d{9})$/, '$1');
}
