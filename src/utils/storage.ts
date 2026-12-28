export function parseStoredJSON<T>(value: string | null, fallback: T): T {
  if (!value) return fallback;
  try {
    const parsed: unknown = JSON.parse(value);
    if (parsed === null) return fallback;
    if (Array.isArray(fallback) && !Array.isArray(parsed)) return fallback;
    if (!Array.isArray(fallback) && typeof parsed !== typeof fallback) return fallback;
    return parsed as T;
  } catch { return fallback; }
}

export function getStoredValue(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}

let storageWarningShown = false;
export function saveStoredValue(key: string, value: string): void {
  try { localStorage.setItem(key, value); }
  catch {
    if (!storageWarningShown) {
      console.warn('Browser cache is unavailable or full. Database saves are handled separately.');
      storageWarningShown = true;
    }
  }
}
