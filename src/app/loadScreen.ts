const KEY = 'crm:reloaded-at';

/** After a new version is published, an open tab asks for screen files that no longer exist.
    Reload once to pick up the new version. If that was just tried, or the browser is offline, let the error show. */
export async function loadScreen<M>(load: () => Promise<M>): Promise<M> {
  try { return await load(); }
  catch (reason) {
    try {
      if (!navigator.onLine || Date.now() - Number(sessionStorage.getItem(KEY) ?? 0) < 60000) throw reason;
      sessionStorage.setItem(KEY, String(Date.now()));
    } catch { throw reason; }
    window.location.reload();
    return new Promise<M>(() => {});
  }
}
