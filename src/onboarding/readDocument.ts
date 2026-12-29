// Reads text from a document photo inside the browser. The image is not sent to
// any outside service: the reader and its English data are served from /ocr.
import type { DocumentKind } from './onboardingApi';

export type ReadDetails = Partial<Record<'client_name' | 'father_name' | 'dob' | 'pan', string>>;

const NOT_A_NAME = /INCOME|TAX|DEPARTMENT|GOVT|GOVERNMENT|INDIA|PERMANENT|ACCOUNT|NUMBER|CARD|SIGNATURE|DATE|BIRTH|FATHER|NAME|MALE|DOB|YEAR|UNIQUE|AUTHORITY|IDENTIFICATION/i;
const clean = (line: string) => line.replace(/[^A-Za-z .']/g, ' ').replace(/\s+/g, ' ').trim();
const nameLike = (line: string) => {
  const text = clean(line);
  return text.length >= 4 && text.length <= 60 && /^[A-Za-z]{2,}/.test(text) && !NOT_A_NAME.test(text) ? text : undefined;
};

export function parseDocumentText(kind: DocumentKind, text: string): ReadDetails {
  const lines = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const found: ReadDetails = {};
  const birth = text.match(/\b(\d{2})[/.-](\d{2})[/.-]((?:19|20)\d{2})\b/);
  const dob = birth && Number(birth[2]) >= 1 && Number(birth[2]) <= 12 && Number(birth[1]) >= 1 && Number(birth[1]) <= 31 ? `${birth[3]}-${birth[2]}-${birth[1]}` : undefined;
  const after = (label: RegExp) => {
    const index = lines.findIndex(line => label.test(line));
    return index < 0 ? undefined : lines.slice(index + 1, index + 3).map(nameLike).find(Boolean);
  };

  if (kind === 'PAN') {
    found.pan = text.toUpperCase().match(/\b[A-Z]{5}\d{4}[A-Z]\b/)?.[0];
    found.dob = dob;
    found.father_name = after(/father/i);
    const label = lines.findIndex(line => /name/i.test(line) && !/father/i.test(line));
    found.client_name = label < 0 ? undefined : lines.slice(label + 1, label + 3).map(nameLike).find(Boolean);
  }
  return Object.fromEntries(Object.entries(found).filter(([, value]) => value)) as ReadDetails;
}

export async function readDocument(kind: DocumentKind, file: File): Promise<ReadDetails> {
  if (!file.type.startsWith('image/') || kind !== 'PAN') return {};
  const { createWorker } = await import('tesseract.js');
  const base = new URL(`${import.meta.env.BASE_URL}ocr`, window.location.origin).href;
  const worker = await createWorker('eng', 1, { workerPath: `${base}/worker.min.js`, corePath: base, langPath: base, workerBlobURL: false, cacheMethod: 'none' });
  try {
    const { data } = await worker.recognize(file);
    return parseDocumentText(kind, data.text);
  } finally {
    await worker.terminate();
  }
}
