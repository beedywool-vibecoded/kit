// Nextcloud as a backend: the person's own Nextcloud (storage/nextcloud.ts connects it with Login
// Flow v2 and keeps the app password). Files go through WebDAV into the app's folder, named after
// mediaOptions().fileName and encrypted like every other storage's (Nextcloud only ever sees
// ciphertext): chunked upload v2 (a folder under remote.php/dav/uploads, chunks of 5 MiB at least
// but the last, then a MOVE of `.file`), so big files go in pieces and each piece can be sent
// again; reads are ranged GETs.
import { randomBytes } from 'node:crypto';
import { fail } from '../../fail.ts';
import {
    folder,
    nextcloudDestination,
    nextcloudFetch,
    nextcloudStatus,
    nextcloudUploads,
} from '../../storage/nextcloud.ts';
import { mediaOptions } from '../options.ts';
import { rangeBody } from './range-body.ts';
import type { Backend, PushResult } from './types.ts';

/** Chunked upload v2 takes chunks of 5 MiB at least (S3 storage below Nextcloud), but the last. */
export const NC_MIN_CHUNK = 5 * 1024 * 1024;
/** and at most 10000 of them: a 20 GB file in chunks of 8 MiB is 2500. */
export const NC_MAX_CHUNKS = 10000;

/**
 * Bytes of `pending` that go in the next chunk: everything when it's the end of the file, else
 * everything once there are 5 MiB (pieces from the browser are 8 MiB), else nothing yet.
 */
export const chunkSize = (pending: number, final: boolean) => (final || pending >= NC_MIN_CHUNK ? pending : 0);

/**
 * A file's path inside the app's folder. Stash kept the folder in its references ("Stash/stash-…"):
 * the folder is the app's own, so such a reference is the same file.
 */
export const ncPath = (ref: string) => {
    const prefix = `${folder()}/`;
    return ref.startsWith(prefix) ? ref.slice(prefix.length) : ref;
};

/** What Nextcloud answered, written for people. */
function answerFail(res: Response, what = 'file'): Error {
    if (res.status === 507)
        return fail(507, 'The Nextcloud is full: free some space or pick another storage.', 'nextcloud_full');
    if (res.status === 404 && what === 'file')
        return fail(404, 'This file is no longer on Nextcloud.', 'nextcloud_missing');
    if (res.status >= 300 && res.status < 400)
        return fail(502, 'The Nextcloud sent the app to another address: connect it again.', 'nextcloud_error');
    console.error(`nextcloud: ${res.status} on ${what}`);
    return fail(502, `Nextcloud answered ${res.status}: try again in a moment.`, 'nextcloud_error');
}

interface NcUpload {
    /** the folder of chunks under uploads/ */
    dir: string;
    /** where the file goes, inside the app's folder */
    path: string;
    /** chunks sent */
    n: number;
}

export const nextcloudBackend: Backend = {
    id: 'nextcloud',
    label: 'Nextcloud',
    ready(owner) {
        const s = nextcloudStatus(owner);
        return Boolean(s && !s.error);
    },
    connected: (owner) => Boolean(nextcloudStatus(owner)),
    async begin(owner, uid, total) {
        const name = mediaOptions().fileName(uid);
        const up: NcUpload = { dir: `${name}-${randomBytes(6).toString('hex')}`, path: name, n: 0 };
        // The app's folder may have been deleted in Nextcloud meanwhile (405: it's there)
        const mk = await nextcloudFetch(owner, '', { method: 'MKCOL' }, 30_000);
        if (!mk.ok && mk.status !== 405) throw answerFail(mk, 'folder');
        // The total lets Nextcloud refuse a file that doesn't fit before any byte goes
        const res = await nextcloudUploads(
            owner,
            up.dir,
            {
                method: 'MKCOL',
                headers: { destination: nextcloudDestination(owner, up.path), 'oc-total-length': String(total) },
            },
            30_000
        );
        if (res.status !== 201) throw answerFail(res, 'upload');
        return JSON.stringify(up);
    },
    async push(owner, _uid, st, pending, final): Promise<PushResult> {
        const up = JSON.parse(st.session) as NcUpload;
        const n = chunkSize(pending.length, final);
        let sent = st.sent;
        const dest = nextcloudDestination(owner, up.path);
        if (n > 0) {
            if (up.n + 1 > NC_MAX_CHUNKS) throw fail(413, 'This file is too large for Nextcloud.', 'nextcloud_error');
            // Numbered from 1; a chunk sent again under the same number replaces itself
            const res = await nextcloudUploads(
                owner,
                `${up.dir}/${String(up.n + 1).padStart(5, '0')}`,
                {
                    method: 'PUT',
                    headers: {
                        destination: dest,
                        'oc-total-length': String(st.total),
                        'content-type': 'application/octet-stream',
                    },
                    body: new Uint8Array(pending.subarray(0, n)),
                },
                10 * 60_000
            );
            if (res.status === 404)
                throw fail(409, 'The upload to Nextcloud expired: send the file again.', 'upload_missing');
            if (!res.ok) throw answerFail(res, 'upload');
            up.n++;
            sent += n;
        }
        const rest = pending.subarray(n);
        if (!final) return { sent, rest, ref: null, session: JSON.stringify(up) };
        if (sent !== st.total)
            throw fail(502, 'Nextcloud did not take the whole file: send it again.', 'nextcloud_error');
        // The chunks become the file
        const res = await nextcloudUploads(
            owner,
            `${up.dir}/.file`,
            {
                method: 'MOVE',
                headers: { destination: dest, 'oc-total-length': String(st.total), overwrite: 'T' },
            },
            10 * 60_000
        );
        if (res.status !== 201 && res.status !== 204) throw answerFail(res, 'upload');
        return { sent, rest: Buffer.alloc(0), ref: up.path, session: JSON.stringify(up) };
    },
    async *read(owner, ref, start, end, signal) {
        const res = await nextcloudFetch(owner, ncPath(ref), { headers: { range: `bytes=${start}-${end}` }, signal });
        if (res.status !== 200 && res.status !== 206) throw answerFail(res);
        yield* rangeBody(res, start, end);
    },
    async remove(owner, ref) {
        const res = await nextcloudFetch(owner, ncPath(ref), { method: 'DELETE' }, 30_000);
        if (!res.ok && res.status !== 404) throw answerFail(res);
    },
};
