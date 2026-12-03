// Writing encrypted bytes where a file lives, piece by piece as they arrive (the server never keeps
// a file). Backends take whole pieces of their own size (Drive: 256 KiB, Telegram: 512 KiB,
// Nextcloud: 5 MiB at least) while encrypted chunks are 1 MiB + 16: what doesn't fill a whole piece
// waits in memory until the next request (under 512 KiB per upload for Drive and Telegram; Nextcloud
// takes each 8 MiB piece whole; a restart loses it, and the browser sends the file again).
import { msg } from '../config.ts';
import { fail } from '../fail.ts';
import { backendOf, beginRemote, type BackendId } from './backends/index.ts';
import type { PushResult, UploadState } from './backends/types.ts';

/** Encrypted bytes of each upload in progress (by file uid) that its backend hasn't taken yet. */
const waiting = new Map<string, Buffer>();

/**
 * One piece of an upload, encrypted (`enc`, starting at `encOffset` of the encrypted file): what
 * waited from the previous piece goes first, and what the backend doesn't take yet waits for the
 * next one.
 */
export async function pushPiece(
    owner: string,
    backend: BackendId,
    uid: string,
    st: UploadState,
    enc: Buffer,
    encOffset: number,
    final: boolean
): Promise<PushResult> {
    const rest = waiting.get(uid) ?? Buffer.alloc(0);
    if (st.sent + rest.length !== encOffset) throw fail(409, msg('media.uploadStep'), 'upload_offset');
    const out = await backendOf(backend).push(owner, uid, st, rest.length ? Buffer.concat([rest, enc]) : enc, final);
    if (out.rest.length && !final) waiting.set(uid, Buffer.from(out.rest));
    else waiting.delete(uid);
    return out;
}

/**
 * pushPiece, and when the very first piece fails (nothing is anywhere yet), the upload starts again
 * on the owner's next storage: the file goes there as a backup. Later pieces fail as they are
 * (the browser sends them again).
 */
export async function pushFirstOrMove(
    owner: string,
    backend: BackendId,
    uid: string,
    st: UploadState,
    enc: Buffer,
    encOffset: number,
    final: boolean
): Promise<{ backend: BackendId; out: PushResult }> {
    try {
        return { backend, out: await pushPiece(owner, backend, uid, st, enc, encOffset, final) };
    } catch (e) {
        if (encOffset !== 0 || st.sent !== 0 || waiting.has(uid)) throw e;
        const alt = await beginRemote(owner, uid, st.total, backend).catch(() => null);
        if (!alt) throw e;
        console.error(
            `media: ${backendOf(backend).label} failed on the first piece, the file goes to ${backendOf(alt.backend).label}`,
            e
        );
        return {
            backend: alt.backend,
            out: await pushPiece(owner, alt.backend, uid, { ...st, session: alt.session }, enc, 0, final),
        };
    }
}

/** An upload abandoned: what waited for it goes. */
export const forgetPiece = (uid: string) => void waiting.delete(uid);
