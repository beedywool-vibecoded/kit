// What a place that keeps files (Google Drive, a Telegram account, a Nextcloud, or one of the app's
// own) does for the media pipeline. Every byte it sees is ciphertext (media/crypto.ts): a backend
// only moves encrypted bytes, never opens them. Callers don't pick one: backends/index.ts routes
// each new file to the account's favorite, and to the next one when the favorite fails; each file
// remembers where it went.

/** The storages the kit brings. */
export type BuiltinBackend = 'drive' | 'telegram' | 'nextcloud';
/** A built-in storage, or one an app registered (Stash's files still on the server's disk). */
export type BackendId = BuiltinBackend | (string & {});

/** An upload in progress: its backend's own state (sealed in the database), and where it stands. */
export interface UploadState {
    session: string;
    /** encrypted bytes the backend has committed */
    sent: number;
    total: number;
}

export interface PushResult {
    sent: number;
    /** bytes of `pending` the backend didn't take yet (they go first with the next piece) */
    rest: Buffer;
    /** the file's reference once the backend has it all */
    ref: string | null;
    /** the upload's state now (Telegram's changes as documents fill up, Nextcloud's counts its chunks; Drive's never does) */
    session: string;
}

export interface Backend {
    id: BackendId;
    /** Named in logs and messages: "Google Drive", "Telegram", "Nextcloud". */
    label: string;
    /** Configured on this server, connected for this account, and working: new files may go there. */
    ready(owner: string): boolean;
    /** Connected for this account (even when the connection has stopped working). */
    connected(owner: string): boolean;
    /**
     * On the server itself (Stash's older files on its disk): its chunks never go in the disk cache,
     * which would only copy them.
     */
    local?: boolean;
    /** Opens an upload of `total` encrypted bytes; the name it gets says nothing of the content. */
    begin(owner: string, uid: string, total: number): Promise<string>;
    /**
     * Sends `pending` (encrypted bytes from `st.sent` on): everything when `final`, else what the
     * backend takes in whole pieces, the rest coming back to wait for the next request.
     */
    push(owner: string, uid: string, st: UploadState, pending: Buffer, final: boolean): Promise<PushResult>;
    /** Encrypted bytes [start, end] of a stored file, in pieces, in order. */
    read(owner: string, ref: string, start: number, end: number, signal: AbortSignal): AsyncGenerator<Buffer>;
    remove(owner: string, ref: string): Promise<void>;
}
