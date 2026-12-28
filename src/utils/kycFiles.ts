// File bytes for the local portal. Metadata continues to use the existing KYC store.
function openFiles(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('stocketics-kyc-files', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('files');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function saveKYCFile(file: File): Promise<string> {
  void file;
  throw new Error('Secure KYC cloud storage is Not configured. Document upload is disabled.');
}

export async function downloadKYCFile(id?: string): Promise<void> {
  if (!id) throw new Error('No saved file is available. Please attach the document again.');
  const db = await openFiles();
  try {
    const file = await new Promise<File | undefined>((resolve, reject) => {
      const request = db.transaction('files').objectStore('files').get(id);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    if (!file) throw new Error('This document is not saved in this browser. Please attach it again.');
    const url = URL.createObjectURL(file);
    const link = document.createElement('a');
    link.href = url; link.download = file.name; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  } finally { db.close(); }
}

export async function readKYCFile(id: string): Promise<File> {
  const db = await openFiles();
  try {
    const file = await new Promise<File | undefined>((resolve, reject) => {
      const request = db.transaction('files').objectStore('files').get(id);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    if (!file) throw new Error('The scan is unavailable in this browser. Ask the employee to attach it again.');
    return file;
  } finally { db.close(); }
}
