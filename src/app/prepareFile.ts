/** What a file input may offer: PDFs, scans and any phone photo. */
export const SCANS = '.pdf,.jpg,.jpeg,.jfif,.png,.webp,.bmp,.gif,.heic,.heif,application/pdf,image/*';
export const SCANS_HELP = 'PDF, JPG, PNG or a phone photo. Large photos are made smaller for you.';
const MB = 1024 * 1024; const MAX = 5 * MB;

/** The real format, read from the file itself. Names and types given by phones and scanners are often missing or wrong. */
async function formatOf(file: File) {
  const b = new Uint8Array(await file.slice(0, 1024).arrayBuffer()); const text = String.fromCharCode(...b);
  if (text.includes('%PDF-')) return 'pdf'; if (b[0] === 0xff && b[1] === 0xd8) return 'jpg'; if (text.startsWith('\x89PNG')) return 'png';
  if (/^(II\*\0|MM\0\*)/.test(text)) return 'tiff'; if (/^ftyp(hei|hev|mif1|msf1)/.test(text.slice(4, 16))) return 'heic';
  return 'other';
}
/** Makes a scan or photo ready to store as a PDF, JPG or PNG under 5 MB. */
export async function prepareFile(file: File): Promise<File> {
  if (!file.size) throw new Error('This file is empty. Choose it again, or scan it again.');
  const format = await formatOf(file); const base = file.name.replace(/\.[^.]+$/, '') || 'document';
  if (format === 'pdf') { if (file.size > MAX) throw new Error('This PDF is larger than 5 MB. Scan it again at a lower quality, or upload a photo of the page.'); return new File([file], `${base}.pdf`, { type: 'application/pdf' }); }
  if (['jpg', 'png'].includes(format) && file.size <= 1.5 * MB) return new File([file], `${base}.${format}`, { type: format === 'jpg' ? 'image/jpeg' : 'image/png' });
  let picture: ImageBitmap;
  try { picture = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
  catch { throw new Error(format === 'heic' ? 'This browser cannot open iPhone HEIC photos. Take a screenshot of the photo and upload that.' : format === 'tiff' ? 'This browser cannot open TIFF scans. Save the scan as PDF or JPG and upload that.' : ['jpg', 'png'].includes(format) ? 'This picture is damaged and cannot be opened. Take or scan it again.' : 'This is not a picture or a PDF. Choose a PDF, JPG or PNG file.'); }
  try {
    for (const side of [2400, 1800, 1300]) {
      const scale = Math.min(1, side / Math.max(picture.width, picture.height)); const canvas = document.createElement('canvas'); canvas.width = Math.max(1, Math.round(picture.width * scale)); canvas.height = Math.max(1, Math.round(picture.height * scale));
      const pen = canvas.getContext('2d'); if (!pen) break; pen.fillStyle = '#fff'; pen.fillRect(0, 0, canvas.width, canvas.height); pen.drawImage(picture, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>(done => canvas.toBlob(done, 'image/jpeg', 0.86)); if (blob && blob.size <= 2 * MB) return new File([blob], `${base}.jpg`, { type: 'image/jpeg' });
    }
  } finally { picture.close(); }
  throw new Error('This picture could not be made small enough. Take it again closer to the card.');
}
