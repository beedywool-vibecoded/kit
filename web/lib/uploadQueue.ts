// An upload queue's rules, without Vue or the browser (Frames' lib/uploadQueue.ts and the queue
// pieces of Frames' and Stash's lib/media.ts): the states a file goes through, their order on screen,
// what pause, resume, retry, an error or a reload does to a file, the pieces it is sent in, which
// files are already there, and the lines and titles the queue shows. The app keeps what is its own:
// the network code, where files go (albums, storages), what is kept in IndexedDB, and its own words
// for a line (`own` below). Tested in Node (uploadQueue.test.ts).
import { kt } from './kitText.ts';

// checking: its fingerprint and the duplicate check; duplicate: already there, waiting for Skip or
// Keep; saving: kept locally first (Stash encrypts on the device); needsFile: after a reload, the
// file itself is gone and must be chosen again
export type JobStatus =
    | 'checking'
    | 'duplicate'
    | 'waiting'
    | 'preparing'
    | 'saving'
    | 'sending'
    | 'paused'
    | 'needsFile'
    | 'done'
    | 'failed';

/** What the queue's list and lines read of a file. */
export interface JobView {
    status: JobStatus;
    size: number;
    /** bytes sent (or saved), for the progress bar */
    sent: number;
    /** the server's message when it failed (written for people) */
    error: string;
}

/** What the rules below change on a file. The optional parts are for queues that resume and retry
 *  by themselves (Frames); a simpler queue (Stash) leaves them out. */
export interface JobState extends JobView {
    /** bytes the server confirmed: a retry starts there */
    confirmed: number;
    /** the server's upload, once begun */
    uploadId?: number | string | null;
    /** network failures in a row (retried by themselves a few times) */
    tries?: number;
    /** times started over after the server lost the upload */
    restarts?: number;
    /** ask the server where to resume before sending (after a reload, a file chosen again) */
    resync?: boolean;
}

/** The size of a piece: the servers take 8 MiB a request at most. */
export const PIECE = 8 * 1024 * 1024;

/** The pieces a file is sent in, one request each. */
export function pieces(size: number, piece = PIECE): { offset: number; length: number }[] {
    const out: { offset: number; length: number }[] = [];
    for (let offset = 0; offset < size; offset += piece) out.push({ offset, length: Math.min(piece, size - offset) });
    return out;
}

/** A picked file's kind, from its type (the icon, the name when it has none). */
export const fileKind = (type: string): 'image' | 'video' | 'audio' | 'file' =>
    type.startsWith('video/')
        ? 'video'
        : type.startsWith('image/')
          ? 'image'
          : type.startsWith('audio/')
            ? 'audio'
            : 'file';

// ---- States ----

/** Still to go up (not finished, failed or waiting for its file). */
export const pending = (s: JobStatus) =>
    s === 'checking' ||
    s === 'duplicate' ||
    s === 'waiting' ||
    s === 'preparing' ||
    s === 'saving' ||
    s === 'sending' ||
    s === 'paused';
/** Going up (or being saved) right now. */
export const running = (s: JobStatus) => s === 'preparing' || s === 'saving' || s === 'sending';

const ORDER: Record<JobStatus, number> = {
    failed: 0,
    needsFile: 1,
    sending: 2,
    saving: 3,
    preparing: 4,
    duplicate: 5,
    checking: 6,
    waiting: 7,
    paused: 8,
    done: 9,
};

/** What still needs an eye first: failures, then what is moving, then what waits, then done. */
export const sortJobs = <T extends Pick<JobView, 'status'> & { key: number }>(jobs: readonly T[]) =>
    [...jobs].sort((a, b) => ORDER[a.status] - ORDER[b.status] || a.key - b.key);

/** Pause all: what is waiting or going up stops where the server confirmed. */
export function pauseJob(j: JobState): boolean {
    if (j.status !== 'waiting' && !running(j.status)) return false;
    j.status = 'paused';
    j.sent = j.confirmed;
    return true;
}

/** Resume: a paused file waits its turn again. */
export function resumeJob(j: Pick<JobView, 'status'>): boolean {
    if (j.status !== 'paused') return false;
    j.status = 'waiting';
    return true;
}

/** Retry a failed file, from the last piece the server confirmed. */
export function retryJob(j: JobState): boolean {
    if (j.status !== 'failed') return false;
    j.status = 'waiting';
    j.error = '';
    if (j.tries !== undefined) j.tries = 0;
    j.sent = j.confirmed;
    return true;
}

/** The file is here again (chosen again, or read through its handle): it goes on where it was. */
export function fileBack(j: JobState): boolean {
    if (j.status !== 'needsFile') return false;
    j.status = 'waiting';
    j.error = '';
    j.resync = j.uploadId != null;
    return true;
}

/**
 * After a reload: null drops it (finished), else the job as it comes back. Without its file it
 * waits for it; with it, it resumes from what the server holds (checked first).
 */
export function restoreJob<J extends JobState>(j: J, hasFile: boolean): J | null {
    if (j.status === 'done') return null;
    const out: J = { ...j, sent: j.confirmed, tries: 0, resync: j.uploadId != null };
    if (!hasFile) out.status = 'needsFile';
    else if (j.status === 'paused' || j.status === 'failed') out.status = j.status;
    else out.status = 'waiting';
    return out;
}

// ---- Errors ----

export interface UploadError {
    message: string;
    /** HTTP status; 0: the network */
    status: number;
    code?: string;
}

/** The server lost the upload (a restart, a day idle, the storage's session gone): start over. */
export const RESTART_CODES: readonly string[] = ['upload_missing', 'upload_offset', 'drive_session_gone'];
/** Network failures retried by themselves before the file shows Retry. */
export const AUTO_TRIES = 3;

export interface ErrorPolicy {
    restartCodes?: readonly string[];
    /** starting over at most this many times */
    restarts?: number;
    tries?: number;
}

/**
 * What a failed request does to its file: `retry` waits `retryDelay(tries)` and goes again by itself
 * (the network; the server lost the upload: a new one), `hold` waits for the connection, `failed`
 * shows the message with Retry.
 */
export function afterError(
    j: JobState,
    e: UploadError,
    online: boolean,
    policy: ErrorPolicy = {}
): 'retry' | 'hold' | 'failed' {
    const { restartCodes = RESTART_CODES, restarts = 2, tries = AUTO_TRIES } = policy;
    j.sent = j.confirmed;
    if (e.code && restartCodes.includes(e.code) && (j.restarts ?? 0) < restarts) {
        j.restarts = (j.restarts ?? 0) + 1;
        j.uploadId = null;
        j.confirmed = j.sent = 0;
        j.resync = false;
        j.status = 'waiting';
        return 'retry';
    }
    if (e.status === 0 && !online) {
        j.status = 'waiting';
        j.error = '';
        return 'hold';
    }
    if ((e.status === 0 || e.status >= 500) && (j.tries ?? 0) < tries) {
        j.tries = (j.tries ?? 0) + 1;
        j.status = 'waiting';
        return 'retry';
    }
    j.status = 'failed';
    j.error = e.message;
    return 'failed';
}
/** How long before an automatic retry (the network failing several times in a row). */
export const retryDelay = (tries: number) => [0, 2000, 5000, 15000][Math.min(3, Math.max(0, tries))]!;

/** A file chosen again for the files that need it: the same file (name, size, date), else the row's own by size. */
export function matchFile<J extends { status: JobStatus; name: string; size: number; lastModified: number }>(
    jobs: readonly J[],
    f: { name: string; size: number; lastModified: number },
    row?: J
): J | null {
    const waiting = jobs.filter((j) => j.status === 'needsFile');
    const same = waiting.find((j) => j.name === f.name && j.size === f.size && j.lastModified === f.lastModified);
    if (same) return same;
    if (row && row.status === 'needsFile' && row.size === f.size) return row;
    return waiting.find((j) => j.name === f.name && j.size === f.size) ?? null;
}

// ---- Duplicates ----

/** `list` cut in groups of `n` (a server checking 500 fingerprints at a time). */
export function chunk<T>(list: readonly T[], n: number): T[][] {
    const out: T[][] = [];
    for (let i = 0; i < list.length; i += Math.max(1, n)) out.push(list.slice(i, i + Math.max(1, n)));
    return out;
}

/**
 * The keys of files already there: the server knows the fingerprint (`found`), or the same file
 * comes twice in what was added (the second one).
 */
export function duplicateKeys(
    jobs: readonly { key: number; hash: string | null }[],
    found: Record<string, unknown>,
    seen = new Set<string>()
): Set<number> {
    const out = new Set<number>();
    for (const j of jobs) {
        if (!j.hash) continue;
        if (found[j.hash] !== undefined || seen.has(j.hash)) out.add(j.key);
        seen.add(j.hash);
    }
    return out;
}

/** Skip or Keep for a batch's duplicates: the keys to drop (Skip), or none and they go on (Keep). */
export function applyChoice<J extends { key: number; status: JobStatus; batch: number }>(
    jobs: readonly J[],
    batch: number,
    choice: 'skip' | 'keep'
): number[] {
    const dups = jobs.filter((j) => j.batch === batch && j.status === 'duplicate');
    if (choice === 'skip') return dups.map((j) => j.key);
    for (const j of dups) j.status = 'waiting';
    return [];
}

export const duplicateTitle = (n: number) => kt('uploadAlreadyThereCount', String(n));

/** The recent choices with `id` first (at most `max`): the destinations last used come first. */
export const pushRecent = <T>(recent: readonly T[], id: T, max = 20) =>
    [id, ...recent.filter((x) => x !== id)].slice(0, max);

// ---- Lines ----

// lib/format.ts imports Vue (its shared clock), which Node can't load here: its formatBytes, the same
export function bytes(n: number): string {
    if (n < 1024) return `${n} B`;
    const units = ['KB', 'MB', 'GB', 'TB'];
    let v = n;
    let u = -1;
    while (v >= 1024 && u < units.length - 1) {
        v /= 1024;
        u++;
    }
    return `${v < 9.95 ? v.toFixed(1).replace(/\.0$/, '') : Math.round(v)} ${units[u]}`;
}

/** "3.2 MB of 12 MB" */
export const bytesOf = (sent: number, size: number) => `${bytes(sent)} ${kt('ofTotal', bytes(size))}`;

/** A file's share sent (0..1), for its own bar. */
export const jobFraction = (j: Pick<JobView, 'status' | 'size' | 'sent'>) =>
    j.status === 'done' ? 1 : Math.min(1, Math.max(0, j.sent / Math.max(1, j.size)));

export interface LineOptions<J> {
    /** Offline: what waits says it waits for the connection (it goes on by itself once back) */
    online?: boolean;
    /** The app's own line for a file, when it has one (Frames: "encrypted on Google Drive" once
     *  done; Stash: a file leaving the device "to Telegram"); null or undefined: the kit's */
    own?: (j: J) => string | null | undefined;
}

/** The line under a file's name in the queue. */
export function jobLine<J extends JobView>(j: J, o: LineOptions<J> = {}): string {
    const own = o.own?.(j);
    if (own != null) return own;
    switch (j.status) {
        case 'failed':
            return j.error;
        case 'done':
            return bytes(j.size);
        case 'waiting':
            return o.online === false ? kt('uploadWaitsConnection') : kt('uploadWaiting', bytes(j.size));
        case 'preparing':
            return kt('uploadPreparing');
        case 'checking':
            return kt('uploadChecking');
        case 'duplicate':
            return kt('uploadAlreadyThere');
        case 'paused':
            return kt('uploadPaused', bytesOf(j.sent, j.size));
        case 'saving':
            return kt('uploadSaving', bytesOf(j.sent, j.size));
        case 'needsFile':
            return kt('uploadNeedsFile');
        case 'sending':
            return bytesOf(j.sent, j.size);
    }
}

/** How many files are in each part of the queue (what the actions above it offer). */
export function queueCounts(jobs: readonly Pick<JobView, 'status'>[]) {
    const n = (f: (s: JobStatus) => boolean) => jobs.filter((j) => f(j.status)).length;
    return {
        /** pending and not paused: Pause all */
        going: n((s) => pending(s) && s !== 'paused'),
        paused: n((s) => s === 'paused'),
        failed: n((s) => s === 'failed'),
        needsFile: n((s) => s === 'needsFile'),
        done: n((s) => s === 'done'),
    };
}

export interface TitleOptions<J> {
    /** "3 files" in the app's words ("3 photos"); kitText's `uploadFiles` by default */
    count?: (n: number) => string;
    /** The app's own title, when it has one (Stash: "Sending 3 files to Telegram"); null: the kit's */
    own?: (jobs: readonly J[]) => string | null | undefined;
}

/** The queue's title: what is left (or paused), else what failed, else what was added. */
export function queueTitle<J extends JobView>(jobs: readonly J[], o: TitleOptions<J> = {}): string {
    const own = o.own?.(jobs);
    if (own != null) return own;
    const count = o.count ?? ((n: number) => kt('uploadFiles', String(n)));
    const c = queueCounts(jobs);
    const left = c.going + c.paused;
    const failed = c.failed + c.needsFile;
    if (left && c.paused === left) return kt('uploadPausedTitle', count(left));
    if (left) return kt('uploadAdding', count(left));
    if (failed) return kt('uploadNotAdded', count(failed));
    return kt('uploadAdded', count(jobs.length));
}

/** Bytes sent and in all (done files count whole). */
export function queueBytes(jobs: readonly Pick<JobView, 'status' | 'size' | 'sent'>[]) {
    const size = jobs.reduce((s, j) => s + j.size, 0);
    const sent = jobs.reduce((s, j) => s + (j.status === 'done' ? j.size : Math.min(j.sent, j.size)), 0);
    return { sent, size };
}

/** 0..1 of everything queued (done files count whole). */
export function queueProgress(jobs: readonly Pick<JobView, 'status' | 'size' | 'sent'>[]): number {
    const { sent, size } = queueBytes(jobs);
    return size ? Math.min(1, sent / size) : 0;
}
