import { db, saveSettings, TABLES, today } from '../db';

// Backups are encrypted with a passphrase (AES-256-GCM, key from PBKDF2) because
// the file holds children's school records and may sit in Downloads or the cloud.
const b64 = (buf: ArrayBuffer | Uint8Array) => {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function keyFrom(pass: string, salt: Uint8Array) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: salt as BufferSource, iterations: 310000, hash: 'SHA-256' },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function encrypt(plain: string, pass: string) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await keyFrom(pass, salt), new TextEncoder().encode(plain));
  return JSON.stringify({ app: 'rprtwrtr', v: 1, salt: b64(salt), iv: b64(iv), data: b64(data) });
}

export async function decrypt(file: string, pass: string) {
  const f = JSON.parse(file);
  if (f.app !== 'rprtwrtr') throw new Error('This is not a RprtWrtr backup file.');
  try {
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: unb64(f.iv) },
      await keyFrom(pass, unb64(f.salt)),
      unb64(f.data),
    );
    return new TextDecoder().decode(plain);
  } catch {
    throw new Error('Wrong passphrase, or the file is damaged.');
  }
}

// Stored files (iSAMS templates) are bytes, which JSON cannot hold; they travel as base64.
const toJson = (_k: string, v: unknown) =>
  v instanceof ArrayBuffer || v instanceof Uint8Array ? { $bytes: b64(v) } : v;
const fromJson = (_k: string, v: unknown) =>
  v && typeof v === 'object' && typeof (v as { $bytes?: unknown }).$bytes === 'string' ? unb64((v as { $bytes: string }).$bytes).buffer : v;
export const dumpJson = (dump: unknown) => JSON.stringify(dump, toJson);
export const parseDump = (json: string) => JSON.parse(json, fromJson) as Record<string, unknown[]>;

export async function makeBackup(pass: string) {
  const dump: Record<string, unknown[]> = {};
  for (const t of TABLES) dump[t] = await db.table(t).toArray();
  const blob = new Blob([await encrypt(dumpJson(dump), pass)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `rprtwrtr-backup-${today()}.rwbackup`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  await saveSettings({ lastBackup: today() });
}

export async function restoreBackup(file: File, pass: string) {
  const dump = parseDump(await decrypt(await file.text(), pass));
  await db.transaction('rw', TABLES.map((t) => db.table(t)), async () => {
    for (const t of TABLES) {
      await db.table(t).clear();
      if (Array.isArray(dump[t])) await db.table(t).bulkPut(dump[t]);
    }
  });
}
