// Accounts and access. An account comes from BlackLight SSO (id = the OIDC sub). Access is for
// verified e-mail addresses only: the admins of ADMINS, or the addresses of the allowlist that the
// admins manage in Settings > Access, or that an invite let in (allowByInvite). An address an admin
// removed stays out until an admin lets it in again: an invite can't bring it back.
import { db } from '../db.ts';
import { env, msg } from '../config.ts';
import { fail } from '../fail.ts';

let ready = false;
function tables() {
    if (ready) return;
    ready = true;
    db.exec(`
CREATE TABLE IF NOT EXISTS users (
  sub TEXT PRIMARY KEY,
  email TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL DEFAULT '',
  picture TEXT NOT NULL DEFAULT '',
  created INTEGER NOT NULL,
  last_login INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS allowlist (
  entry TEXT PRIMARY KEY,
  added_by TEXT NOT NULL,
  added INTEGER NOT NULL,
  note TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS allowlist_removed (
  entry TEXT PRIMARY KEY,
  removed INTEGER NOT NULL
);
`);
    // Pictures saved before BlackLight had a stable photo address: point them at it once
    const old = db
        .prepare("SELECT sub, picture FROM users WHERE picture LIKE '%/api/uploads/profile-photos/%'")
        .all() as {
        sub: string;
        picture: string;
    }[];
    const fix = db.prepare('UPDATE users SET picture = ? WHERE sub = ?');
    for (const u of old) fix.run(stablePicture(u.sub, u.picture), u.sub);
}

/**
 * BlackLight gives each uploaded photo a new file address and deletes the old file, so an address
 * kept from sign-in goes dead when the person changes their photo. Its stable address
 * (/api/users/<sub>/photo) always leads to the current one: a photo file's address becomes that.
 */
export function stablePicture(sub: string, picture: string): string {
    const m = /^(https?:\/\/[^/]+)\/api\/uploads\/profile-photos\/[^/?#]+$/.exec(picture);
    return m ? `${m[1]}/api/users/${encodeURIComponent(sub)}/photo` : picture;
}

const EMAIL = /^[^@\s]+@[a-z0-9.-]+\.[a-z]{2,}$/;

export interface User {
    sub: string;
    email: string;
    name: string;
    picture: string;
    admin: boolean;
    /** Signed in without being on the allowlist: only what was shared with them (auth.guest). */
    guest?: boolean;
}

export const adminsFromEnv = () =>
    (env('ADMINS') ?? '')
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean);

// An unverified address counts for nothing: anyone could type it when signing up
const verifiedEmail = (u: { email: string; emailVerified?: boolean }) =>
    u.email && u.emailVerified !== false ? u.email.toLowerCase() : '';

export function isAdmin(u: { email: string; emailVerified?: boolean }): boolean {
    const email = verifiedEmail(u);
    return Boolean(email) && adminsFromEnv().includes(email);
}

export function isAllowed(u: { email: string; emailVerified?: boolean }): boolean {
    if (isAdmin(u)) return true;
    const email = verifiedEmail(u);
    tables();
    return Boolean(email) && Boolean(db.prepare('SELECT 1 FROM allowlist WHERE entry = ?').get(email));
}

export function upsertUser(u: { sub: string; email: string; name: string; picture: string }) {
    tables();
    db.prepare(
        `INSERT INTO users (sub, email, name, picture, created, last_login) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(sub) DO UPDATE SET email = excluded.email, name = excluded.name, picture = excluded.picture, last_login = excluded.last_login`
    ).run(u.sub, u.email.toLowerCase(), u.name, stablePicture(u.sub, u.picture), Date.now(), Date.now());
}

export function userBySub(sub: string): User | null {
    tables();
    const r = db.prepare('SELECT sub, email, name, picture FROM users WHERE sub = ?').get(sub) as
        | Omit<User, 'admin'>
        | undefined;
    return r ? { ...r, admin: isAdmin(r) } : null;
}

export function listUsers() {
    tables();
    return (
        db
            .prepare(
                'SELECT sub, email, name, picture, created, last_login AS lastLogin FROM users ORDER BY last_login DESC'
            )
            .all() as {
            sub: string;
            email: string;
            name: string;
            picture: string;
            created: number;
            lastLogin: number;
        }[]
    ).map((u) => ({ ...u, admin: isAdmin(u), allowed: isAllowed({ ...u, emailVerified: true }) }));
}

export function listAllowlist() {
    tables();
    return db.prepare('SELECT entry, added_by AS addedBy, added, note FROM allowlist ORDER BY added DESC').all();
}

/** An admin lets an address in (Settings > Access): their note replaces an earlier one, and an
 *  earlier removal is forgotten. */
export function addAllowed(entry: string, by: string, note = '') {
    tables();
    const e = entry.trim().toLowerCase();
    if (!EMAIL.test(e)) throw fail(400, msg('auth.email'), 'invite_email');
    db.prepare('INSERT OR REPLACE INTO allowlist (entry, added_by, added, note) VALUES (?, ?, ?, ?)').run(
        e,
        by,
        Date.now(),
        note.slice(0, 200)
    );
    db.prepare('DELETE FROM allowlist_removed WHERE entry = ?').run(e);
}

/** Whether an admin took this address off the allowlist (and no admin let it in again since). */
export function removedByAdmin(entry: string) {
    tables();
    return Boolean(db.prepare('SELECT 1 FROM allowlist_removed WHERE entry = ?').get(entry.trim().toLowerCase()));
}

/**
 * An invite lets an address in (an app's invite links or e-mail invites): never one an admin
 * removed, and an entry already there keeps its own note and author. False when the address stays out.
 */
export function allowByInvite(entry: string, by: string, note = ''): boolean {
    tables();
    const e = entry.trim().toLowerCase();
    if (!EMAIL.test(e) || removedByAdmin(e)) return false;
    db.prepare('INSERT OR IGNORE INTO allowlist (entry, added_by, added, note) VALUES (?, ?, ?, ?)').run(
        e,
        by,
        Date.now(),
        note.slice(0, 200)
    );
    return true;
}

/** An admin takes an address off the allowlist: remembered, so an invite can't bring it back. */
export function removeAllowed(entry: string) {
    tables();
    const e = entry.trim().toLowerCase();
    db.prepare('DELETE FROM allowlist WHERE entry = ?').run(e);
    db.prepare('INSERT OR REPLACE INTO allowlist_removed (entry, removed) VALUES (?, ?)').run(e, Date.now());
}
