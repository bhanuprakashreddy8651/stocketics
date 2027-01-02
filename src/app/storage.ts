/* What the CRM keeps in this browser. Storage can be switched off, so every use may fail quietly. */
import type { Me } from './core';

const PERSON = 'crm:me';
const SIGN_IN = /^sb-.+-auth-token/;
const quietly = <T,>(work: () => T, otherwise: T): T => { try { return work(); } catch { return otherwise; } };
const signInKeys = () => Object.keys(localStorage).filter(k => SIGN_IN.test(k));

/** The person signed in on this device, if their sign-in is still here. */
export const rememberedPerson = (): Me | null => quietly(() => {
  const me = JSON.parse(localStorage.getItem(PERSON) ?? 'null') as Me | null; if (!me?.userId || !me.role) return null;
  return signInKeys().some(k => (JSON.parse(localStorage.getItem(k) ?? 'null') as { user?: { id?: string } } | null)?.user?.id === me.userId) ? me : null;
}, null);
export const rememberPerson = (me: Me) => quietly(() => localStorage.setItem(PERSON, JSON.stringify(me)), undefined);
export const forgetPerson = () => quietly(() => { localStorage.removeItem(PERSON); for (const k of Object.keys(sessionStorage)) if (k.startsWith('crm:wished')) sessionStorage.removeItem(k); }, undefined);
export const forgetSignIn = () => quietly(() => { signInKeys().forEach(k => localStorage.removeItem(k)); localStorage.removeItem(PERSON); }, undefined);

/** The birthday popup opens by itself once a day for each sign-in. */
const wishKey = (user: string, day: string) => `crm:wished:${user}:${day}`;
export const alreadyWished = (user: string, day: string) => quietly(() => sessionStorage.getItem(wishKey(user, day)) === '1', false);
export const rememberWish = (user: string, day: string) => quietly(() => sessionStorage.setItem(wishKey(user, day), '1'), undefined);

/** The numbers this person last saw behind the bell, so later arrivals can be marked as new. */
export const seenWork = (user: string): Record<string, number> => quietly(() => JSON.parse(localStorage.getItem(`crm:bell:${user}`) ?? '{}') as Record<string, number>, {});
export const keepSeen = (user: string, seen: Record<string, number>) => quietly(() => localStorage.setItem(`crm:bell:${user}`, JSON.stringify(seen)), undefined);

/** The old CRM kept copies of leads, clients and payments in the browser. Nothing reads them now, so they are cleared. */
export function clearOldCache() {
  quietly(() => { for (const store of [localStorage, sessionStorage]) for (const k of Object.keys(store)) if (/^(apex_crm_|apex_config_|stocketics_)/.test(k)) store.removeItem(k); }, undefined);
  quietly(() => { void navigator.serviceWorker?.getRegistrations().then(all => all.forEach(r => void r.unregister())).catch(() => {}); }, undefined);
  quietly(() => { void window.caches?.keys().then(names => names.filter(n => /apex|stocketics|workbox/i.test(n)).forEach(n => void caches.delete(n))).catch(() => {}); }, undefined);
}
