// A bounded cache of recently read chunks, on the server's disk: encrypted chunks exactly as the
// storage holds them (never plaintext), so a video watched again or scrubbed back and forth doesn't
// go to Google, Telegram or Nextcloud each time. Least recently used chunks go first past
// CACHE_MAX_MB; unset or 0, the default, means no cache (and nothing touches the disk).
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { env } from '../config.ts';
import { dataDir, db } from '../db.ts';

const MB = 1024 * 1024;

/** The cache's size in bytes (CACHE_MAX_MB): 0, no cache. */
export const cacheMax = () => {
    const n = Number(env('CACHE_MAX_MB'));
    return n > 0 ? n * MB : 0;
};

const cacheDir = () => join(dataDir(), 'media', 'cache');
const file = (uid: string, idx: number) => join(cacheDir(), uid, String(idx));

let ready = false;
function tables() {
    if (ready) return;
    ready = true;
    db.exec(`
CREATE TABLE IF NOT EXISTS media_cache (
  uid TEXT NOT NULL,
  idx INTEGER NOT NULL,
  bytes INTEGER NOT NULL,
  used INTEGER NOT NULL,
  PRIMARY KEY (uid, idx)
);
CREATE INDEX IF NOT EXISTS media_cache_used ON media_cache (used);
`);
}

export function cacheGet(uid: string, idx: number): Buffer | null {
    if (!cacheMax()) return null;
    tables();
    if (!db.prepare('SELECT 1 FROM media_cache WHERE uid = ? AND idx = ?').get(uid, idx)) return null;
    try {
        const b = readFileSync(file(uid, idx));
        db.prepare('UPDATE media_cache SET used = ? WHERE uid = ? AND idx = ?').run(Date.now(), uid, idx);
        return b;
    } catch {
        db.prepare('DELETE FROM media_cache WHERE uid = ? AND idx = ?').run(uid, idx);
        return null;
    }
}

export function cacheHas(uid: string, idx: number): boolean {
    if (!cacheMax()) return false;
    tables();
    return Boolean(db.prepare('SELECT 1 FROM media_cache WHERE uid = ? AND idx = ?').get(uid, idx));
}

export function cachePut(uid: string, idx: number, data: Buffer) {
    const max = cacheMax();
    if (data.length > max) return;
    tables();
    try {
        mkdirSync(join(cacheDir(), uid), { recursive: true });
        writeFileSync(file(uid, idx), data);
    } catch {
        return; // a full disk only costs the cache
    }
    db.prepare('INSERT OR REPLACE INTO media_cache (uid, idx, bytes, used) VALUES (?, ?, ?, ?)').run(
        uid,
        idx,
        data.length,
        Date.now()
    );
    evict(max);
}

function evict(max: number) {
    let total = cacheUsed();
    if (total <= max) return;
    const old = db.prepare('SELECT uid, idx, bytes FROM media_cache ORDER BY used ASC').all() as {
        uid: string;
        idx: number;
        bytes: number;
    }[];
    for (const r of old) {
        if (total <= max) break;
        total -= r.bytes;
        rmSync(file(r.uid, r.idx), { force: true });
        db.prepare('DELETE FROM media_cache WHERE uid = ? AND idx = ?').run(r.uid, r.idx);
    }
}

/** Bytes in the cache now. */
export function cacheUsed(): number {
    tables();
    return (db.prepare('SELECT COALESCE(SUM(bytes), 0) AS n FROM media_cache').get() as { n: number }).n;
}

/** A file deleted: its cached chunks go too. */
export function cacheDrop(uid: string) {
    tables();
    rmSync(join(cacheDir(), uid), { recursive: true, force: true });
    db.prepare('DELETE FROM media_cache WHERE uid = ?').run(uid);
}
