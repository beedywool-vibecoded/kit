// What must not sit in the database as plain text: the Google refresh token, the Telegram session, the
// Nextcloud app password, and whatever the app seals with the same key (its files' keys, API keys).
// STORAGE_SECRET_KEY (64 hex characters) or, when empty, a key made once into DATA_DIR/storage.key.
// Losing the key means connecting every account again, and anything else sealed with it is lost.
// configureSecret() keeps an older app's names (Stash: STASH_SECRET_KEY read when STORAGE_SECRET_KEY
// is unset, secret.key, its own prefix and magic) so what it already sealed stays readable.
import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { dataDir } from '../db.ts';

interface SecretNames {
    /** The variable holding the key (default STORAGE_SECRET_KEY). */
    envVar: string;
    /** Older names of that variable, read when it is unset (Stash: ['STASH_SECRET_KEY']). */
    oldEnvVars: string[];
    /** The key file in DATA_DIR when the variable is empty (default storage.key). */
    file: string;
    /** Prefix of each purpose's sub-key (default 'storage'). */
    purposePrefix: string;
    /** First 4 bytes of a sealed value (default 'STG1'). */
    magic: string;
}

let names: SecretNames = {
    envVar: 'STORAGE_SECRET_KEY',
    oldEnvVars: [],
    file: 'storage.key',
    purposePrefix: 'storage',
    magic: 'STG1',
};
let cached: Buffer | null = null;

/** Before anything is sealed: the names an existing app already used. */
export function configureSecret(n: Partial<SecretNames>) {
    if (n.magic && Buffer.byteLength(n.magic) !== 4) throw new Error('configureSecret: magic is 4 bytes.');
    names = { ...names, ...n };
    cached = null;
}

/**
 * Which key seals: the variable, unless a key file made earlier (the server ran without it) holds
 * another one. That file already sealed connections and files, so switching would make all of them
 * unreadable for good: it stays in charge, with a warning. Exported for the tests.
 */
export function pickKey(envValue: string | undefined, made: string): { hex: string; warn: boolean } {
    const v = envValue?.trim() ?? '';
    if (v && !/^[0-9a-f]{64}$/i.test(v))
        throw new Error(`${names.envVar} must be 64 hex characters (openssl rand -hex 32).`);
    if (v && made && made.toLowerCase() !== v.toLowerCase()) return { hex: made, warn: true };
    return { hex: v || made, warn: false };
}

export function secretKey(): Buffer {
    if (cached) return cached;
    const envValue = [names.envVar, ...names.oldEnvVars].map((n) => process.env[n]?.trim()).find(Boolean);
    const dir = dataDir();
    mkdirSync(dir, { recursive: true });
    const file = join(dir, names.file);
    if (!envValue && !existsSync(file)) writeFileSync(file, randomBytes(32).toString('hex'), { mode: 0o600 });
    const made = existsSync(file) ? readFileSync(file, 'utf8').trim() : '';
    const { hex, warn } = pickKey(envValue, made);
    if (warn)
        console.warn(
            `${names.envVar} is ignored: ${file} was made before it was set and still seals what is stored. ` +
                `Set ${names.envVar} to that file's value (and keep it safe), or, only if nothing is stored yet, ` +
                'delete the file.'
        );
    cached = Buffer.from(hex, 'hex');
    return cached;
}

/** A key of its own per purpose (HMAC of the secret key), so no two uses share one (an app wraps its
 *  files' keys with subKey('media')). */
export const subKey = (purpose: string) =>
    createHmac('sha256', secretKey()).update(`${names.purposePrefix}:${purpose}`).digest();

/** AES-256-GCM bound to `aad` (what the value is, "drive:<sub>"): a value moved elsewhere fails. */
export function seal(aad: string, data: Buffer): Buffer {
    const iv = randomBytes(12);
    const c = createCipheriv('aes-256-gcm', subKey('seal'), iv);
    c.setAAD(Buffer.from(aad));
    const ct = Buffer.concat([c.update(data), c.final()]);
    return Buffer.concat([Buffer.from(names.magic), iv, c.getAuthTag(), ct]);
}

export function unseal(aad: string, blob: Buffer): Buffer {
    if (blob.length < 32 || !blob.subarray(0, 4).equals(Buffer.from(names.magic)))
        throw new Error('Not a sealed value.');
    const d = createDecipheriv('aes-256-gcm', subKey('seal'), blob.subarray(4, 16));
    d.setAAD(Buffer.from(aad));
    d.setAuthTag(blob.subarray(16, 32));
    return Buffer.concat([d.update(blob.subarray(32)), d.final()]);
}

/** A token or a session as text for the database. */
export const sealText = (aad: string, text: string) => seal(aad, Buffer.from(text)).toString('base64url');

/** null when the value was sealed with another key (or is not sealed at all): connect again. */
export function unsealText(aad: string, sealed: string | null | undefined): string | null {
    if (!sealed) return null;
    try {
        return unseal(aad, Buffer.from(sealed, 'base64url')).toString();
    } catch {
        return null;
    }
}

/** HMAC-SHA256 (base64url) with a key of its own per purpose (the consent's state binds Google's
 *  answer to one account). */
export const mac = (purpose: string, data: string) =>
    createHmac('sha256', subKey(`mac:${purpose}`))
        .update(data)
        .digest('base64url');
