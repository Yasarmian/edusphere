/**
 * Holds newly issued temporary credentials in memory only, so they can be shown once on the next
 * screen after a client-side navigation. Nothing is written to browser storage.
 */
export interface IssuedCredential { role: string; name: string; username: string; temporaryPassword: string }
const store = new Map<string, IssuedCredential[]>();
export const putCredentials = (key: string, c: IssuedCredential[]) => { if (c.length) store.set(key, c); };
export const takeCredentials = (key: string) => { const c = store.get(key) ?? []; store.delete(key); return c; };
