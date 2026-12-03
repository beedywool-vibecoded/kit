// Google Drive as a backend (the calls themselves are in storage/drive.ts): a resumable upload per
// file into the app's folder, taking pieces in multiples of 256 KiB but the last; reads are ranged
// downloads.
import { fail } from '../../fail.ts';
import {
    driveAccount,
    driveConfigured,
    driveDelete,
    downloadRange,
    DRIVE_UNIT,
    putRange,
    startUpload,
} from '../../storage/drive.ts';
import { mediaOptions } from '../options.ts';
import { rangeBody } from './range-body.ts';
import type { Backend, PushResult, UploadState } from './types.ts';

/**
 * Sends `pending` (the bytes from `st.sent` on) to Drive: everything when `final` (then returns the
 * file id), else the whole 256 KiB pieces, returning what Drive didn't take yet.
 */
export async function drivePush(owner: string, st: UploadState, pending: Buffer, final: boolean): Promise<PushResult> {
    let sent = st.sent;
    let rest = pending;
    const out = (ref: string | null): PushResult => ({ sent, rest, ref, session: st.session });
    for (let tries = 0; tries < 6; tries++) {
        const n = final ? rest.length : rest.length - (rest.length % DRIVE_UNIT);
        if (n === 0 && !final) return out(null);
        const r = await putRange(owner, st.session, rest.subarray(0, n), sent, st.total);
        if ('id' in r) {
            if (!final) throw fail(502, 'Google Drive closed the upload early: send the file again.', 'drive_error');
            sent = st.total;
            rest = Buffer.alloc(0);
            return out(r.id);
        }
        // Drive may keep fewer bytes than sent: the rest goes again
        if (r.committed < sent || r.committed > sent + n)
            throw fail(409, 'The upload to Google Drive got out of step: send the file again.', 'drive_session_gone');
        rest = rest.subarray(r.committed - sent);
        const progressed = r.committed > sent;
        sent = r.committed;
        if (!final) return out(null);
        if (!progressed && tries > 1) break;
    }
    throw fail(502, 'Google Drive did not take the whole file: send it again.', 'drive_error');
}

export const driveBackend: Backend = {
    id: 'drive',
    label: 'Google Drive',
    ready(owner) {
        const a = driveConfigured() ? driveAccount(owner) : null;
        return Boolean(a && !a.broken);
    },
    connected: (owner) => Boolean(driveConfigured() && driveAccount(owner)),
    begin: (owner, uid, total) => startUpload(owner, mediaOptions().fileName(uid), total),
    push: (owner, _uid, st, pending, final) => drivePush(owner, st, pending, final),
    async *read(owner, ref, start, end, signal) {
        yield* rangeBody(await downloadRange(owner, ref, start, end, signal), start, end);
    },
    remove: (owner, ref) => driveDelete(owner, ref),
};
