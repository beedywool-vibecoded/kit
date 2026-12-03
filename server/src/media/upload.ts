// Uploads, whatever the app's table looks like. A big file comes from the browser in pieces of
// 8 MiB (whole chunks but the last), in order: openUpload() picks the storage and makes the file's
// key, receivePiece() encrypts each piece and pushes it, and the app keeps what they return in its
// own row (Frames: up_received, up_sent, dest, up_session, ref). A small file goes at once with
// saveWhole(). The app checks who may upload where, and words "no storage" its own way.
import { randomBytes } from 'node:crypto';
import { msg } from '../config.ts';
import { fail } from '../fail.ts';
import { sealText, unsealText } from '../storage/secret.ts';
import { backendOf, beginRemote, isBackend, removeRemote, storeWhole, type BackendId } from './backends/index.ts';
import { cacheDrop } from './cache.ts';
import { CHUNK, ENC_CHUNK, encSize, encryptRun, newFileKey, unwrapKey, wrapKey } from './crypto.ts';
import type { StoredFile } from './file.ts';
import { mediaOptions } from './options.ts';
import { forgetPiece, pushFirstOrMove } from './writer.ts';

/** Largest piece of an upload in one request (the browser sends several for a big video). */
export const PIECE = 8 * CHUNK;

/** Pictures and videos only. SVG is refused: opened on its own it could run script on this origin. */
export function kindOf(mime: string): 'image' | 'video' {
    const m = mime.toLowerCase();
    if (/^image\/[a-z0-9.+-]+$/.test(m) && !m.includes('svg')) return 'image';
    if (/^video\/[a-z0-9.+-]+$/.test(m)) return 'video';
    throw fail(415, msg('media.type'), 'media_type');
}

/** The size the client announced, checked: a whole number of bytes, within maxFile. */
export function checkSize(v: unknown): number {
    const size = Number(v);
    if (!Number.isInteger(size) || size <= 0) throw fail(400, msg('media.empty'), 'media_empty');
    const max = mediaOptions().maxFile;
    if (size > max) throw fail(413, msg('media.tooLarge', { max: sizeText(max) }), 'media_too_large');
    return size;
}

const sizeText = (b: number) =>
    b >= 1024 ** 3 ? `${Math.round(b / 1024 ** 3)} GB` : `${Math.max(1, Math.round(b / 1024 ** 2))} MB`;

// Control characters (a name is one line of plain text)
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]/g;

/** A file's name as given by the client: one line, 200 characters at most; `fallback` when empty. */
export const cleanFileName = (name: unknown, fallback = 'Untitled') =>
    (typeof name === 'string' ? name.replace(CONTROL, '').trim().slice(0, 200) : '') || fallback;

/** A new random uid: a file's id everywhere, never shown. */
export const newUid = () => randomBytes(16).toString('hex');

const sealSession = (uid: string, session: string) => sealText(`${mediaOptions().sessionAad}:${uid}`, session);
const openSession = (uid: string, sealed: string | null) => unsealText(`${mediaOptions().sessionAad}:${uid}`, sealed);

export interface OpenedUpload {
    uid: string;
    /** the file's key, wrapped: kept in the row */
    wrapped: Buffer;
    /** where the file goes (the row's `dest`) */
    backend: BackendId;
    /** the storage's upload state, sealed (the row's `up_session`) */
    session: string;
    /** the favorite failed or isn't connected: the browser says where it went */
    fallback: boolean;
}

/** Opens an upload of `size` plaintext bytes on the owner's storage. null: no storage connected. */
export async function openUpload(owner: string, size: number): Promise<OpenedUpload | null> {
    const uid = newUid();
    const fk = newFileKey();
    const begun = await beginRemote(owner, uid, encSize(size));
    if (!begun) return null;
    return {
        uid,
        wrapped: wrapKey(uid, fk),
        backend: begun.backend,
        session: sealSession(uid, begun.session),
        fallback: begun.fallback,
    };
}

/** An upload in progress, as the app's row keeps it. */
export interface UploadRow {
    uid: string;
    owner: string;
    size: number;
    wrapped: Uint8Array;
    /** where it goes */
    dest: string;
    /** plaintext bytes received */
    received: number;
    /** encrypted bytes the storage has */
    sent: number;
    /** the sealed upload state */
    session: string | null;
}

export interface PieceResult {
    /** the piece was already there (sent twice): nothing else changed */
    again: boolean;
    received: number;
    sent: number;
    /** where it goes now (the favorite failed on the first piece: the next storage) */
    backend: BackendId;
    session: string;
    /** the file's reference once the storage has it all */
    ref: string | null;
}

const busy = new Set<string>();

/**
 * One piece of plaintext at `offset`; pieces come in order (a piece sent twice is taken once). The
 * app writes the result into its row before answering, and reads EXIF or whatever else from `data`.
 */
export async function receivePiece(up: UploadRow, offset: number, data: Buffer): Promise<PieceResult> {
    if (offset + data.length <= up.received && data.length > 0)
        return {
            again: true,
            received: up.received,
            sent: up.sent,
            backend: up.dest,
            session: up.session ?? '',
            ref: null,
        };
    if (offset !== up.received)
        throw fail(409, msg('media.uploadOffset', { from: String(up.received) }), 'upload_offset');
    const end = offset + data.length;
    if (!data.length || data.length > PIECE || end > up.size || (end < up.size && data.length % CHUNK !== 0))
        throw fail(400, msg('media.uploadPiece'), 'upload_piece');
    if (busy.has(up.uid)) throw fail(409, msg('media.uploadBusy'), 'upload_busy');
    busy.add(up.uid);
    try {
        const session = openSession(up.uid, up.session);
        if (!session || !isBackend(up.dest)) throw fail(409, msg('media.uploadGone'), 'upload_missing');
        const enc = encryptRun(unwrapKey(up.uid, up.wrapped), up.uid, offset / CHUNK, data);
        const { backend, out } = await pushFirstOrMove(
            up.owner,
            up.dest,
            up.uid,
            { session, sent: up.sent, total: encSize(up.size) },
            enc,
            (offset / CHUNK) * ENC_CHUNK,
            end === up.size
        );
        return {
            again: false,
            received: end,
            sent: out.sent,
            backend,
            session: sealSession(up.uid, out.session),
            ref: out.ref,
        };
    } finally {
        busy.delete(up.uid);
    }
}

/** Before an upload becomes a file: every byte is there and the storage confirmed it. */
export function checkComplete(up: Pick<UploadRow, 'received' | 'size' | 'dest'>, ref: string | null): string {
    if (up.received !== up.size || !ref || !isBackend(up.dest))
        throw fail(409, msg('media.uploadIncomplete'), 'upload_incomplete');
    return ref;
}

/** A whole file at once (a small one: a picture sent from another app). null: no storage connected. */
export async function saveWhole(
    owner: string,
    data: Buffer
): Promise<{ uid: string; wrapped: Buffer; backend: BackendId; ref: string; fallback: boolean } | null> {
    if (!data.length) throw fail(400, msg('media.empty'), 'media_empty');
    const uid = newUid();
    const fk = newFileKey();
    const saved = await storeWhole(owner, uid, encryptRun(fk, uid, 0, data));
    return saved && { uid, wrapped: wrapKey(uid, fk), ...saved };
}

/**
 * A file deleted (after its row went: its wrapped key with it, so a copy that can't be removed, its
 * storage disconnected, can never be read again either), or an upload abandoned. Never throws: a
 * storage that refuses is logged.
 */
export async function removeFile(f: Pick<StoredFile, 'uid' | 'owner' | 'backend' | 'ref'>) {
    forgetPiece(f.uid);
    cacheDrop(f.uid);
    const where = f.backend;
    if (!where || !f.ref || !isBackend(where)) return;
    await removeRemote(f.owner, where, f.ref).catch((e) =>
        console.error(`media: deleting from ${backendOf(where).label} failed`, e)
    );
}
