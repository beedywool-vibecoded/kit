// Where an account's files go: its favorite storage (Google Drive, Telegram or Nextcloud, picked in
// Settings), or the next working one when the favorite fails (not connected, out of space, an upload
// refused). Each file remembers where it went (its backend and its reference there), and is read and
// deleted there. Nothing moves by itself afterwards. An app may register a storage of its own
// (Stash: the files older versions kept on the server's disk, read until they move).
import { db } from '../../db.ts';
import { driveOwners } from '../../storage/drive.ts';
import { nextcloudOwners } from '../../storage/nextcloud.ts';
import { telegramConfigured, telegramOwners } from '../../storage/telegram.ts';
import { mediaOptions } from '../options.ts';
import { driveBackend } from './drive.ts';
import { nextcloudBackend } from './nextcloud.ts';
import { telegramBackend } from './telegram.ts';
import type { Backend, BackendId } from './types.ts';

export type { Backend, BackendId, BuiltinBackend, PushResult, UploadState } from './types.ts';

const backends = new Map<BackendId, Backend>([
    ['drive', driveBackend],
    ['telegram', telegramBackend],
    ['nextcloud', nextcloudBackend],
]);
/** The order backends are tried in after the favorite. */
let order: BackendId[] = ['drive', 'telegram', 'nextcloud'];

/**
 * Adds a storage of the app's own, or replaces a built-in one (a test's in-memory storage).
 * `tryNewFiles`: new files may go there (after the built-in ones); a read-only one (older files on
 * the disk) leaves it off.
 */
export function registerBackend(b: Backend, opts: { tryNewFiles?: boolean } = {}) {
    backends.set(b.id, b);
    if (opts.tryNewFiles && !order.includes(b.id)) order = [...order, b.id];
}

/** The storages new files may go to, in the order tried after the favorite (an app offering fewer). */
export function setBackendOrder(ids: BackendId[]) {
    for (const id of ids) if (!backends.has(id)) throw new Error(`setBackendOrder: no backend "${id}".`);
    order = [...ids];
}

export const isBackend = (v: unknown): v is BackendId => typeof v === 'string' && backends.has(v);

export function backendOf(id: BackendId): Backend {
    const b = backends.get(id);
    if (!b) throw new Error(`No storage "${id}".`);
    return b;
}

let ready = '';
function table(): string {
    const t = mediaOptions().favoriteTable;
    if (ready === t) return t;
    db.exec(`CREATE TABLE IF NOT EXISTS ${t} (owner TEXT PRIMARY KEY, favorite TEXT NOT NULL);`);
    ready = t;
    return t;
}

/** The favorite: the one chosen when it is connected, else the first one connected, else null. */
export function favoriteOf(owner: string): BackendId | null {
    const chosen = (
        db.prepare(`SELECT favorite FROM ${table()} WHERE owner = ?`).get(owner) as { favorite: string } | undefined
    )?.favorite;
    if (chosen && order.includes(chosen) && backendOf(chosen).connected(owner)) return chosen;
    return order.find((id) => backendOf(id).connected(owner)) ?? null;
}

export function setFavorite(owner: string, id: BackendId) {
    db.prepare(`INSERT OR REPLACE INTO ${table()} (owner, favorite) VALUES (?, ?)`).run(owner, id);
}

/** A storage just connected (StorageOptions.onConnect): the first one an account connects becomes its favorite. */
export function connectedNow(owner: string, id: BackendId) {
    if (db.prepare(`SELECT 1 FROM ${table()} WHERE owner = ?`).get(owner)) return;
    setFavorite(owner, order.find((x) => x !== id && backendOf(x).connected(owner)) ?? id);
}

/** The backends to try, in order: the favorite, then the others; working ones only. */
export function storageOrder(owner: string, skip?: BackendId): Backend[] {
    const fav = favoriteOf(owner);
    const ids = fav ? [fav, ...order.filter((x) => x !== fav)] : order;
    return ids.filter((id) => id !== skip && backendOf(id).ready(owner)).map(backendOf);
}

/** Whether new files of this account can be kept anywhere. */
export const hasStorage = (owner: string) => storageOrder(owner).length > 0;

/** Accounts with a working built-in storage (background jobs walk them). */
export function storageOwners(): string[] {
    return [...new Set([...driveOwners(), ...(telegramConfigured() ? telegramOwners() : []), ...nextcloudOwners()])];
}

/**
 * Opens an upload where the account keeps files: the favorite, else the next one. null: nowhere
 * to keep it. `fallback`: the favorite failed, the file goes to another one.
 */
export async function beginRemote(
    owner: string,
    uid: string,
    total: number,
    skip?: BackendId
): Promise<{ backend: BackendId; session: string; fallback: boolean } | null> {
    const tries = storageOrder(owner, skip);
    if (!tries.length) return null;
    const fav = favoriteOf(owner);
    let last: unknown;
    for (const b of tries) {
        try {
            const session = await b.begin(owner, uid, total);
            return { backend: b.id, session, fallback: b.id !== fav };
        } catch (e) {
            last = e;
            console.error(`media: ${b.label} refused a new file, trying the next storage`, e);
        }
    }
    throw last;
}

/** A whole encrypted file at once: to the favorite, else (it failed) to the next one. null: nowhere. */
export async function storeWhole(
    owner: string,
    uid: string,
    enc: Buffer
): Promise<{ backend: BackendId; ref: string; fallback: boolean } | null> {
    const tries = storageOrder(owner);
    if (!tries.length) return null;
    const fav = favoriteOf(owner);
    let last: unknown;
    for (const b of tries) {
        try {
            const session = await b.begin(owner, uid, enc.length);
            const out = await b.push(owner, uid, { session, sent: 0, total: enc.length }, enc, true);
            if (!out.ref) throw new Error(`${b.label} did not confirm the file.`);
            return { backend: b.id, ref: out.ref, fallback: b.id !== fav };
        } catch (e) {
            last = e;
            console.error(`media: saving to ${b.label} failed, trying the next storage`, e);
        }
    }
    throw last;
}

export const readRemote = (
    owner: string,
    id: BackendId,
    ref: string,
    start: number,
    end: number,
    signal: AbortSignal
) => backendOf(id).read(owner, ref, start, end, signal);

export const removeRemote = (owner: string, id: BackendId, ref: string) => backendOf(id).remove(owner, ref);
