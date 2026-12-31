/** The original CRM's two-note chime. Browsers may keep it silent until the page has been clicked. */
export function chime() {
  try {
    const ctx = new AudioContext(), osc = ctx.createOscillator(), gain = ctx.createGain(); osc.type = 'sine'; osc.frequency.setValueAtTime(523.25, ctx.currentTime); osc.frequency.exponentialRampToValueAtTime(783.99, ctx.currentTime + 0.15);
    gain.gain.setValueAtTime(0.15, ctx.currentTime); gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.35); osc.connect(gain); gain.connect(ctx.destination); osc.onended = () => void ctx.close(); osc.start(); osc.stop(ctx.currentTime + 0.35);
  } catch { /* sound is optional */ }
}
