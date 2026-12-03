// File encryption of every stored file. Each file has its own random 256-bit data key, kept in the
// app's database wrapped with the server's media key (subKey('media')): the storages only ever hold
// ciphertext. Content is cut in fixed 1 MiB plaintext chunks, each sealed with AES-256-GCM on its
// own (nonce = the file's 8-byte prefix + the chunk index, AAD = file uid + chunk index), so any
// byte range is served by fetching and opening only the chunks it touches, and a chunk moved to
// another place or another file fails to open. The format is Frames' and Stash's, byte for byte:
// what they stored before the kit stays readable.
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { subKey } from '../storage/secret.ts';

/** Plaintext bytes per chunk. */
export const CHUNK = 1024 * 1024;
const TAG = 16;
/** Ciphertext bytes per full chunk (content + GCM tag). */
export const ENC_CHUNK = CHUNK + TAG;

export const chunkCount = (size: number) => Math.ceil(size / CHUNK);
/** Size of the whole encrypted file: every chunk carries its tag. */
export const encSize = (size: number) => size + TAG * chunkCount(size);
/** Where chunk `i` starts in the encrypted file, and how long it is there. */
export const encSpan = (size: number, i: number) => {
    const start = i * ENC_CHUNK;
    return { start, length: Math.min(CHUNK, size - i * CHUNK) + TAG };
};
/** The chunk holding plaintext byte `byte`. */
export const chunkOf = (byte: number) => Math.floor(byte / CHUNK);

export interface FileKey {
    key: Buffer;
    prefix: Buffer;
}

export const newFileKey = (): FileKey => ({ key: randomBytes(32), prefix: randomBytes(8) });

/** The data key and nonce prefix as stored in the database: wrapped, bound to the file's uid. */
export function wrapKey(uid: string, fk: FileKey): Buffer {
    const iv = randomBytes(12);
    const c = createCipheriv('aes-256-gcm', subKey('media'), iv);
    c.setAAD(Buffer.from(`media-key:${uid}`));
    const ct = Buffer.concat([c.update(Buffer.concat([fk.key, fk.prefix])), c.final()]);
    return Buffer.concat([iv, c.getAuthTag(), ct]);
}

export function unwrapKey(uid: string, wrapped: Uint8Array): FileKey {
    const w = Buffer.from(wrapped);
    const d = createDecipheriv('aes-256-gcm', subKey('media'), w.subarray(0, 12));
    d.setAAD(Buffer.from(`media-key:${uid}`));
    d.setAuthTag(w.subarray(12, 28));
    const plain = Buffer.concat([d.update(w.subarray(28)), d.final()]);
    return { key: plain.subarray(0, 32), prefix: plain.subarray(32, 40) };
}

function nonce(prefix: Buffer, i: number) {
    const n = Buffer.alloc(12);
    prefix.copy(n, 0, 0, 8);
    n.writeUInt32BE(i, 8);
    return n;
}

export function encryptChunk(fk: FileKey, uid: string, i: number, plain: Buffer): Buffer {
    const c = createCipheriv('aes-256-gcm', fk.key, nonce(fk.prefix, i));
    c.setAAD(Buffer.from(`${uid}:${i}`));
    return Buffer.concat([c.update(plain), c.final(), c.getAuthTag()]);
}

export function decryptChunk(fk: FileKey, uid: string, i: number, sealed: Buffer): Buffer {
    const d = createDecipheriv('aes-256-gcm', fk.key, nonce(fk.prefix, i));
    d.setAAD(Buffer.from(`${uid}:${i}`));
    d.setAuthTag(sealed.subarray(sealed.length - TAG));
    return Buffer.concat([d.update(sealed.subarray(0, sealed.length - TAG)), d.final()]);
}

/** Encrypts consecutive plaintext starting at chunk `first` (whole chunks, except the file's last). */
export function encryptRun(fk: FileKey, uid: string, first: number, plain: Buffer): Buffer {
    const out: Buffer[] = [];
    for (let off = 0, i = first; off < plain.length; off += CHUNK, i++)
        out.push(encryptChunk(fk, uid, i, plain.subarray(off, off + CHUNK)));
    return Buffer.concat(out);
}
