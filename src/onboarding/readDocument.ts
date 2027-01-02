// Reads a PAN card photo or scan inside the browser. The image is not sent to
// any outside service: the reader and its English data are served from /ocr.
import { joinReadings, PAN_FIELDS, readPanText, type PanReading } from './panCard';

/** The largest photo inside a scanned PDF. Scanners store each page as one. */
async function photoInPdf(file: File): Promise<Blob | undefined> {
  const bytes = new Uint8Array(await file.arrayBuffer()); const text = new TextDecoder('latin1').decode(bytes); let best: [number, number] | undefined;
  if (/\/Encrypt\b/.test(text)) return;
  for (let at = text.indexOf('/DCTDecode'); at >= 0; at = text.indexOf('/DCTDecode', at + 10)) {
    const from = text.indexOf('\xff\xd8\xff', at); const to = text.indexOf('endstream', from); if (from < 0 || to < 0) break;
    if (from - at < 2000 && (!best || to - from > best[1] - best[0])) best = [from, to];
  }
  return best && new Blob([bytes.slice(...best)], { type: 'image/jpeg' });
}
/** A grey, high-contrast copy at a size the reader works well with, turned if asked. */
function sharpen(picture: ImageBitmap, turn: number): HTMLCanvasElement {
  const scale = Math.min(3, 1900 / Math.max(picture.width, picture.height)); const w = Math.round(picture.width * scale), h = Math.round(picture.height * scale); const side = turn % 180 !== 0;
  const canvas = document.createElement('canvas'); canvas.width = side ? h : w; canvas.height = side ? w : h; const pen = canvas.getContext('2d', { willReadFrequently: true })!;
  pen.translate(canvas.width / 2, canvas.height / 2); pen.rotate(turn * Math.PI / 180); pen.drawImage(picture, -w / 2, -h / 2, w, h);
  const image = pen.getImageData(0, 0, canvas.width, canvas.height); const p = image.data; const shades = new Uint32Array(256);
  for (let i = 0; i < p.length; i += 4) { const g = (p[i] * 77 + p[i + 1] * 150 + p[i + 2] * 29) >> 8; p[i] = g; shades[g]++; }
  const edge = (share: number) => { let seen = 0; for (let g = 0; g < 256; g++) { seen += shades[g]; if (seen >= share * p.length / 4) return g; } return 255; }; const dark = edge(0.01), light = Math.max(dark + 1, edge(0.7));
  for (let i = 0; i < p.length; i += 4) p[i] = p[i + 1] = p[i + 2] = Math.max(0, Math.min(255, (p[i] - dark) * 255 / (light - dark)));
  pen.putImageData(image, 0, 0); return canvas;
}
/** Gives up after a while, so a slow connection never keeps the caller waiting. */
export function readPanCard(file: File): Promise<PanReading> {
  let late: ReturnType<typeof setTimeout>; const limit = new Promise<never>((_, stop) => { late = setTimeout(() => stop(new Error('Reading took too long.')), 60000); });
  return Promise.race([read(file), limit]).finally(() => clearTimeout(late));
}
async function read(file: File): Promise<PanReading> {
  let found: PanReading = { details: {}, unsure: [] };
  const photo = file.type === 'application/pdf' ? await photoInPdf(file) : file; if (!photo) return found;
  const picture = await createImageBitmap(photo, { imageOrientation: 'from-image' });
  const { createWorker, PSM } = await import('tesseract.js');
  const base = new URL(`${import.meta.env.BASE_URL}ocr`, window.location.origin).href;
  const worker = await createWorker('eng', 1, { workerPath: `${base}/worker.min.js`, corePath: `${base}/tesseract-core-simd-lstm.wasm.js`, langPath: base, workerBlobURL: false, cacheMethod: 'none' });
  try {
    // The reader prints a console line for every speck it skips. They are not errors.
    await worker.setParameters({ debug_file: '/dev/null' } as Parameters<typeof worker.setParameters>[0]);
    const started = Date.now(); const done = () => PAN_FIELDS.every(k => found.details[k]) && !found.unsure.length;
    const look = async (turn: number, mode: typeof PSM[keyof typeof PSM]) => { if (done() || Date.now() - started > 25000) return; await worker.setParameters({ tessedit_pageseg_mode: mode }); const { data } = await worker.recognize(sharpen(picture, turn)); const now = readPanText(data.text); found = joinReadings(found, now); return now; };
    await look(0, PSM.AUTO); let way = 0;
    // Nothing useful usually means the photo was taken sideways or upside down.
    if (!found.details.pan && !found.details.dob) for (const turn of [90, 270, 180]) { const now = await look(turn, PSM.AUTO); if (now?.details.pan || now?.details.dob) { way = turn; break; } }
    await look(way, PSM.SINGLE_BLOCK); await look(way, PSM.SPARSE_TEXT);
    return found;
  } finally { picture.close(); await worker.terminate(); }
}
