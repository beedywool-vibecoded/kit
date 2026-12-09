// Google Drive, per account: the consent (scope drive.file: the app only ever sees the files it made
// itself) and the calls a connection needs. The refresh token is sealed in the database, access tokens
// live in memory, and nothing else of the person's Drive is read. The app's files live in a folder of
// its own (named after the app): the end of this file puts, lists, reads, moves and deletes them,
// whole (drivePut) or through resumable uploads and ranged downloads for big files (startUpload).
import { app } from '../config.ts';
import { readCapped } from '../http/capped.ts';
import { addColumns, db } from '../db.ts';
import { fail } from '../fail.ts';
import { sealText, unsealText } from './secret.ts';

export const SCOPE = 'https://www.googleapis.com/auth/drive.file';
// Pointed elsewhere by the tests, which answer with a fake Google
const ACCOUNTS = () => process.env.GOOGLE_ACCOUNTS_URL || 'https://accounts.google.com';
const OAUTH2 = () => process.env.GOOGLE_OAUTH2_URL || 'https://oauth2.googleapis.com';
const API = () => process.env.GOOGLE_API_URL || 'https://www.googleapis.com';
const clientId = () => process.env.GOOGLE_CLIENT_ID?.trim() ?? '';
const clientSecret = () => process.env.GOOGLE_CLIENT_SECRET?.trim() ?? '';

export const driveConfigured = () => Boolean(clientId() && clientSecret());

let ready = false;
function tables() {
    if (ready) return;
    ready = true;
    db.exec(`
CREATE TABLE IF NOT EXISTS storage_drive (
  owner TEXT PRIMARY KEY,
  refresh TEXT NOT NULL,
  email TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL DEFAULT '',
  connected INTEGER NOT NULL,
  broken INTEGER NOT NULL DEFAULT 0
);
`);
    // The app's folder on Drive, found or made once
    addColumns('storage_drive', { folder: 'TEXT' });
}

/** What Settings shows of the connection; never the token. */
export interface DriveAccount {
    email: string;
    name: string;
    /** Google refused the refresh token (revoked from the Google account): connect again. */
    broken: boolean;
    /** When it was connected, in ms. */
    connected: number;
}

export function driveAccount(owner: string): DriveAccount | null {
    tables();
    const r = db.prepare('SELECT email, name, connected, broken FROM storage_drive WHERE owner = ?').get(owner) as
        | (Omit<DriveAccount, 'broken'> & { broken: number })
        | undefined;
    return r ? { ...r, broken: Boolean(r.broken) } : null;
}

const tokens = new Map<string, { token: string; expires: number }>();

async function oauthPost(path: string, form: Record<string, string>) {
    let res: Response;
    try {
        res = await fetch(`${OAUTH2()}${path}`, {
            method: 'POST',
            headers: { 'content-type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams(form),
            signal: AbortSignal.timeout(20_000),
        });
    } catch {
        throw fail(502, 'Google is not responding, try again in a moment.', 'drive_unreachable');
    }
    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    return { ok: res.ok, body };
}

/** The consent page. `offline` and a fresh consent, because Google only hands a refresh token then. */
export function authUrl(state: string, redirect: string) {
    const u = new URL(`${ACCOUNTS()}/o/oauth2/v2/auth`);
    u.search = new URLSearchParams({
        client_id: clientId(),
        redirect_uri: redirect,
        response_type: 'code',
        scope: SCOPE,
        access_type: 'offline',
        prompt: 'consent',
        include_granted_scopes: 'false',
        state,
    }).toString();
    return u.toString();
}

/** Trades the code for tokens, reads who the account is, and keeps the refresh token sealed. */
export async function connectDrive(owner: string, code: string, redirect: string): Promise<DriveAccount> {
    tables();
    const { ok, body } = await oauthPost('/token', {
        grant_type: 'authorization_code',
        code,
        client_id: clientId(),
        client_secret: clientSecret(),
        redirect_uri: redirect,
    });
    if (!ok || typeof body.access_token !== 'string')
        throw fail(400, 'Google refused the connection: try again.', 'drive_refused');
    if (typeof body.refresh_token !== 'string')
        throw fail(
            400,
            'Google gave no lasting access: remove the app from your Google account and connect again.',
            'drive_no_refresh'
        );
    if (typeof body.scope === 'string' && !body.scope.split(' ').includes(SCOPE))
        throw fail(400, 'Allow the app access to its files on Drive, then try again.', 'drive_scope');
    tokens.set(owner, {
        token: body.access_token,
        expires: Date.now() + (Number(body.expires_in) || 3600) * 1000 - 60_000,
    });
    // The same Google account again finds its folder again (ensureFolder): a new connection starts without it
    db.prepare(
        'INSERT OR REPLACE INTO storage_drive (owner, refresh, email, name, connected, broken, folder) VALUES (?, ?, ?, ?, ?, 0, NULL)'
    ).run(owner, sealText(`drive:${owner}`, body.refresh_token), '', '', Date.now());
    // The token is what the connection is; the address is a nicety, so a slow Drive API doesn't undo it
    const about = await driveAbout(owner).catch(() => null);
    if (about)
        db.prepare('UPDATE storage_drive SET email = ?, name = ? WHERE owner = ?').run(about.email, about.name, owner);
    return driveAccount(owner)!;
}

/** Revokes the token at Google (best effort) and forgets it. Files already on Drive stay there. */
export async function disconnectDrive(owner: string) {
    tables();
    const row = db.prepare('SELECT refresh FROM storage_drive WHERE owner = ?').get(owner) as
        | { refresh: string }
        | undefined;
    const refresh = unsealText(`drive:${owner}`, row?.refresh);
    if (refresh) await oauthPost('/revoke', { token: refresh }).catch(() => undefined);
    tokens.delete(owner);
    aboutCache.delete(owner);
    db.prepare('DELETE FROM storage_drive WHERE owner = ?').run(owner);
}

async function accessToken(owner: string): Promise<string> {
    const t = tokens.get(owner);
    if (t && t.expires > Date.now()) return t.token;
    tables();
    const row = db.prepare('SELECT refresh, broken FROM storage_drive WHERE owner = ?').get(owner) as
        | { refresh: string; broken: number }
        | undefined;
    const refresh = unsealText(`drive:${owner}`, row?.refresh);
    if (!row || !refresh)
        throw fail(409, 'Google Drive is not connected: connect it in Settings.', 'drive_not_connected');
    if (row.broken) throw fail(409, 'Google Drive refused access: connect it again in Settings.', 'drive_broken');
    const { ok, body } = await oauthPost('/token', {
        grant_type: 'refresh_token',
        refresh_token: refresh,
        client_id: clientId(),
        client_secret: clientSecret(),
    });
    if (!ok || typeof body.access_token !== 'string') {
        // A revoked or withdrawn consent: only connecting again fixes it, so say so from now on
        if (body.error === 'invalid_grant')
            db.prepare('UPDATE storage_drive SET broken = 1 WHERE owner = ?').run(owner);
        throw fail(409, 'Google Drive refused access: connect it again in Settings.', 'drive_broken');
    }
    tokens.set(owner, {
        token: body.access_token,
        expires: Date.now() + (Number(body.expires_in) || 3600) * 1000 - 60_000,
    });
    return body.access_token;
}

/** A Drive API call with the account's token; one retry with a fresh token on 401. */
export async function driveFetch(
    owner: string,
    path: string,
    init: RequestInit = {},
    timeout = 60_000
): Promise<Response> {
    for (let attempt = 0; ; attempt++) {
        const token = await accessToken(owner);
        const headers = new Headers(init.headers);
        headers.set('authorization', `Bearer ${token}`);
        let res: Response;
        try {
            res = await fetch(path.startsWith('http') ? path : `${API()}${path}`, {
                ...init,
                headers,
                signal: init.signal ?? AbortSignal.timeout(timeout),
            });
        } catch (e) {
            if (init.signal?.aborted) throw e;
            throw fail(502, 'Google Drive is not responding, try again in a moment.', 'drive_unreachable');
        }
        if (res.status === 401 && attempt === 0) {
            tokens.delete(owner);
            continue;
        }
        return res;
    }
}

export interface DriveAbout {
    email: string;
    name: string;
    /** bytes used in the whole Google account, and its limit (null: unlimited or not said) */
    used: number | null;
    limit: number | null;
}

const aboutCache = new Map<string, { at: number; v: DriveAbout }>();

/** Who the connected account is and its space, read once a minute at most. */
export async function driveAbout(owner: string): Promise<DriveAbout> {
    const c = aboutCache.get(owner);
    if (c && Date.now() - c.at < 60_000) return c.v;
    const res = await driveFetch(
        owner,
        '/drive/v3/about?fields=user(emailAddress,displayName),storageQuota(limit,usage)'
    );
    if (!res.ok) throw fail(502, `Google Drive answered ${res.status}: try again in a moment.`, 'drive_error');
    const a = (await res.json()) as {
        user?: { emailAddress?: string; displayName?: string };
        storageQuota?: { limit?: string; usage?: string };
    };
    const v: DriveAbout = {
        email: a.user?.emailAddress ?? '',
        name: a.user?.displayName ?? '',
        used: a.storageQuota?.usage ? Number(a.storageQuota.usage) : null,
        limit: a.storageQuota?.limit ? Number(a.storageQuota.limit) : null,
    };
    aboutCache.set(owner, { at: Date.now(), v });
    return v;
}

// ---- The app's files: plain named files in "Verse/<folder>/" (backup/targets.ts) ----

const FOLDER_MIME = 'application/vnd.google-apps.folder';

async function driveJson<T>(owner: string, path: string, init: RequestInit = {}): Promise<T> {
    const res = await driveFetch(owner, path, init);
    if (!res.ok) throw fail(502, `Google Drive answered ${res.status}: try again in a moment.`, 'drive_error');
    return (await res.json()) as T;
}

/** A value inside a Drive query, quoted as its grammar wants. */
const quote = (v: string) => `'${v.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;

/** A folder named `name` under `parent` (drive.file sees only the folders the app made): found or made. */
async function folderIn(owner: string, name: string, parent: string | null): Promise<string> {
    const query =
        `name = ${quote(name)} and mimeType = '${FOLDER_MIME}' and trashed = false` +
        (parent ? ` and ${quote(parent)} in parents` : '');
    const found = await driveJson<{ files?: { id: string }[] }>(
        owner,
        `/drive/v3/files?q=${encodeURIComponent(query)}&fields=files(id)&spaces=drive`
    );
    const id = found.files?.[0]?.id;
    if (id) return id;
    const made = await driveJson<{ id: string }>(owner, '/drive/v3/files?fields=id', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name, mimeType: FOLDER_MIME, ...(parent ? { parents: [parent] } : {}) }),
    });
    return made.id;
}

/** The app's folder ("Verse" at the root of My Drive), remembered once found. */
export async function driveRoot(owner: string): Promise<string> {
    const row = db.prepare('SELECT folder FROM storage_drive WHERE owner = ?').get(owner) as
        | { folder: string | null }
        | undefined;
    if (row?.folder) return row.folder;
    const id = await folderIn(owner, app().appName, null);
    db.prepare('UPDATE storage_drive SET folder = ? WHERE owner = ?').run(id, owner);
    return id;
}

/** A folder under the app's folder (a song's title, "Backups"): its id. */
export async function driveFolder(owner: string, name: string): Promise<string> {
    const root = await driveRoot(owner);
    const meta = await driveFetch(owner, `/drive/v3/files/${encodeURIComponent(root)}?fields=trashed`);
    const gone = meta.status === 404 || (meta.ok && ((await meta.json()) as { trashed?: boolean }).trashed);
    if (!gone) return folderIn(owner, name, root);
    // The app's folder was deleted from Drive: made again
    db.prepare('UPDATE storage_drive SET folder = NULL WHERE owner = ?').run(owner);
    return folderIn(owner, name, await driveRoot(owner));
}

const uploadHeaders = (type: string, size: number) => ({
    'content-type': 'application/json; charset=UTF-8',
    'x-upload-content-type': type,
    'x-upload-content-length': String(size),
});

/**
 * Puts a file in `folder` (a folder id): `prev` is updated in place (new content, name and folder; its
 * id, and so its links, stay) while it exists, else a new file is made. One resumable session with the
 * whole body in one PUT: a song's files are a few megabytes.
 */
export async function drivePut(
    owner: string,
    folder: string,
    name: string,
    data: Buffer,
    type: string,
    prev: string | null
): Promise<string> {
    let session: string | null = null;
    if (prev) {
        const cur = await driveFetch(owner, `/drive/v3/files/${encodeURIComponent(prev)}?fields=id,parents,trashed`);
        const meta = cur.ok ? ((await cur.json()) as { parents?: string[]; trashed?: boolean }) : null;
        if (!cur.ok) await cur.body?.cancel().catch(() => undefined);
        if (meta && !meta.trashed) {
            const parents = meta.parents ?? [];
            const move = parents.includes(folder)
                ? ''
                : `&addParents=${encodeURIComponent(folder)}&removeParents=${encodeURIComponent(parents.join(','))}`;
            const res = await driveFetch(
                owner,
                `/upload/drive/v3/files/${encodeURIComponent(prev)}?uploadType=resumable&fields=id${move}`,
                { method: 'PATCH', headers: uploadHeaders(type, data.length), body: JSON.stringify({ name }) }
            );
            session = res.ok ? res.headers.get('location') : null;
        }
    }
    if (!session) {
        const res = await driveFetch(owner, '/upload/drive/v3/files?uploadType=resumable&fields=id', {
            method: 'POST',
            headers: uploadHeaders(type, data.length),
            body: JSON.stringify({ name, parents: [folder], mimeType: type }),
        });
        session = res.headers.get('location');
        if (!res.ok || !session)
            throw fail(502, `Google Drive refused the file (${res.status}): try again in a moment.`, 'drive_error');
    }
    const put = await driveFetch(
        owner,
        session,
        { method: 'PUT', headers: { 'content-type': type }, body: new Uint8Array(data) },
        300_000
    );
    if (put.status !== 200 && put.status !== 201)
        throw fail(502, `Google Drive refused the file (${put.status}): try again in a moment.`, 'drive_error');
    return ((await put.json()) as { id: string }).id;
}

export interface DriveFile {
    id: string;
    name: string;
    size: number;
    modified: number;
}

/** The files of a folder (not its folders), newest first. */
export async function driveList(owner: string, folder: string): Promise<DriveFile[]> {
    const query = `${quote(folder)} in parents and trashed = false and mimeType != '${FOLDER_MIME}'`;
    const out: DriveFile[] = [];
    let page = '';
    do {
        const r = await driveJson<{
            files?: { id: string; name: string; size?: string; modifiedTime?: string }[];
            nextPageToken?: string;
        }>(
            owner,
            `/drive/v3/files?q=${encodeURIComponent(query)}&fields=nextPageToken,files(id,name,size,modifiedTime)` +
                `&orderBy=modifiedTime%20desc&pageSize=200&spaces=drive${page ? `&pageToken=${encodeURIComponent(page)}` : ''}`
        );
        for (const f of r.files ?? [])
            out.push({
                id: f.id,
                name: f.name,
                size: Number(f.size ?? 0),
                modified: f.modifiedTime ? Date.parse(f.modifiedTime) : 0,
            });
        page = r.nextPageToken ?? '';
    } while (page && out.length < 2000);
    return out;
}

/** A file's bytes, at most `max`: past that `tooBig()` is thrown and the download cut. */
export async function driveGet(owner: string, fileId: string, max: number, tooBig: () => Error): Promise<Buffer> {
    const res = await driveFetch(owner, `/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`);
    if (res.status === 404) throw fail(404, 'This file is no longer on Google Drive.', 'drive_missing');
    if (!res.ok) throw fail(502, `Google Drive answered ${res.status}: try again in a moment.`, 'drive_error');
    return readCapped(res, max, tooBig);
}

export async function driveDelete(owner: string, fileId: string) {
    const res = await driveFetch(owner, `/drive/v3/files/${encodeURIComponent(fileId)}`, { method: 'DELETE' });
    if (!res.ok && res.status !== 404)
        throw fail(502, `Google Drive answered ${res.status}: try again in a moment.`, 'drive_error');
    // The space it took is free again: the next driveAbout() reads it afresh
    aboutCache.delete(owner);
}

/** Moves and renames a file without sending it again (a renamed song's WAV). */
export async function driveMove(owner: string, fileId: string, folder: string, name: string): Promise<string> {
    const cur = await driveJson<{ parents?: string[] }>(
        owner,
        `/drive/v3/files/${encodeURIComponent(fileId)}?fields=parents`
    );
    const parents = cur.parents ?? [];
    const move = parents.includes(folder)
        ? ''
        : `&addParents=${encodeURIComponent(folder)}&removeParents=${encodeURIComponent(parents.join(','))}`;
    const r = await driveJson<{ id: string }>(owner, `/drive/v3/files/${encodeURIComponent(fileId)}?fields=id${move}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name }),
    });
    return r.id;
}

/** Deletes one of the app's folders once nothing is left in it (a renamed song's old folder). */
export async function driveDeleteFolderIfEmpty(owner: string, folder: string) {
    const query = `${quote(folder)} in parents and trashed = false`;
    const r = await driveJson<{ files?: unknown[] }>(
        owner,
        `/drive/v3/files?q=${encodeURIComponent(query)}&fields=files(id)&pageSize=1&spaces=drive`
    );
    if (!r.files?.length) await driveDelete(owner, folder);
}

// ---- Big files: resumable uploads in pieces, ranged downloads (Frames, Stash) ----

/** Resumable uploads take pieces in multiples of this, except the last one. */
export const DRIVE_UNIT = 256 * 1024;

/** Opens a resumable upload of `total` bytes in `folder` (default the app's folder): its session URL. */
export async function startUpload(owner: string, name: string, total: number, folder?: string): Promise<string> {
    const parent = folder ?? (await driveRoot(owner));
    const res = await driveFetch(owner, '/upload/drive/v3/files?uploadType=resumable&fields=id', {
        method: 'POST',
        headers: uploadHeaders('application/octet-stream', total),
        body: JSON.stringify({ name, parents: [parent], mimeType: 'application/octet-stream' }),
    });
    const loc = res.headers.get('location');
    if (!res.ok || !loc)
        throw fail(502, `Google Drive refused the upload (${res.status}): try again in a moment.`, 'drive_error');
    return loc;
}

/**
 * Sends bytes [start, start + data.length) of the upload. Returns the file id when Drive has it
 * all, else how many bytes Drive has committed (it may keep fewer than were sent).
 */
export async function putRange(
    owner: string,
    session: string,
    data: Buffer,
    start: number,
    total: number
): Promise<{ id: string } | { committed: number }> {
    const range = data.length ? `bytes ${start}-${start + data.length - 1}/${total}` : `bytes */${total}`;
    const res = await driveFetch(
        owner,
        session,
        { method: 'PUT', headers: { 'content-range': range }, body: new Uint8Array(data) },
        300_000
    );
    if (res.status === 200 || res.status === 201) return { id: ((await res.json()) as { id: string }).id };
    if (res.status === 308) {
        const r = res.headers.get('range')?.match(/bytes=0-(\d+)/);
        return { committed: r ? Number(r[1]) + 1 : 0 };
    }
    if (res.status === 404 || res.status === 410)
        throw fail(409, 'The upload to Google Drive expired: send the file again.', 'drive_session_gone');
    throw fail(502, `Google Drive refused the upload (${res.status}): try again.`, 'drive_error');
}

/** Bytes [start, end] of a file, as a stream. */
export async function downloadRange(
    owner: string,
    fileId: string,
    start: number,
    end: number,
    signal?: AbortSignal
): Promise<Response> {
    const res = await driveFetch(owner, `/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`, {
        headers: { range: `bytes=${start}-${end}` },
        signal,
    });
    if (res.status === 404) throw fail(404, 'This file is no longer on Google Drive.', 'drive_missing');
    if (!res.ok) throw fail(502, `Google Drive answered ${res.status}: try again in a moment.`, 'drive_error');
    return res;
}

/** Accounts with a working connection (background jobs). */
export function driveOwners(): string[] {
    tables();
    return (db.prepare('SELECT owner FROM storage_drive WHERE broken = 0').all() as { owner: string }[]).map(
        (r) => r.owner
    );
}
