// After a new version is published, an open tab can ask for a screen file that no longer exists. Reload once to get the new version.
const RELOADED = 'crm:reloaded-at';
export async function newest<M>(load: () => Promise<M>): Promise<M> {
  try { return await load(); } catch (reason) {
    await new Promise(r => setTimeout(r, 1500));
    let last = Date.now(); try { last = Number(sessionStorage.getItem(RELOADED)) || 0; } catch { /* without storage a reload could repeat forever */ }
    if (Date.now() - last < 30000) throw reason;
    sessionStorage.setItem(RELOADED, String(Date.now())); window.location.reload(); return new Promise<M>(() => {});
  }
}
