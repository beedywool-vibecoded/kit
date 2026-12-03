// Push subscriptions: one browser (its endpoint) per owner (an account's sub, or any key the app
// chooses: notifyRouter's ownerOf), at most MAX_PER_USER browsers per
// account (the oldest go). `details` is the browser's "Show details" choice: off, notifications
// stay discreet (the app's name and a neutral line).
// The kit keeps them in its push_subscriptions table. An app with its own store and data (Parcel's
// per-endpoint subscriptions, Lock's `user:`/`link:` owners) hands it over once with usePushStore():
// every kit route and sender then reads and writes through it, and no data moves.
import { db } from '../db.ts';

let ready = false;
/** The table, made on first use (never at import: the app names its database first). */
function tables() {
    if (ready) return;
    ready = true;
    db.exec(`
CREATE TABLE IF NOT EXISTS push_subscriptions (
  endpoint TEXT NOT NULL,
  user_sub TEXT NOT NULL,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  details INTEGER NOT NULL DEFAULT 0,
  created INTEGER NOT NULL,
  last_sent INTEGER,
  PRIMARY KEY (endpoint, user_sub)
);
CREATE INDEX IF NOT EXISTS push_subscriptions_user ON push_subscriptions(user_sub);
`);
}

export interface PushSub {
    endpoint: string;
    p256dh: string;
    auth: string;
    userSub: string;
    details: boolean;
}

interface SubRow {
    endpoint: string;
    p256dh: string;
    auth: string;
    user_sub: string;
    details: number;
}

const toSub = (r: SubRow): PushSub => ({
    endpoint: r.endpoint,
    p256dh: r.p256dh,
    auth: r.auth,
    userSub: r.user_sub,
    details: Boolean(r.details),
});

export const MAX_PER_USER = 20;

function sql_saveSub(user: string, s: { endpoint: string; p256dh: string; auth: string; details: boolean }) {
    tables();
    db.prepare(
        `INSERT INTO push_subscriptions (endpoint, user_sub, p256dh, auth, details, created) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(endpoint, user_sub) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth, details = excluded.details`
    ).run(s.endpoint, user, s.p256dh, s.auth, s.details ? 1 : 0, Date.now());
    db.prepare(
        `DELETE FROM push_subscriptions WHERE user_sub = ? AND endpoint NOT IN
       (SELECT endpoint FROM push_subscriptions WHERE user_sub = ? ORDER BY created DESC LIMIT ?)`
    ).run(user, user, MAX_PER_USER);
}

function sql_getSub(user: string, endpoint: string): PushSub | null {
    tables();
    const r = db
        .prepare('SELECT * FROM push_subscriptions WHERE endpoint = ? AND user_sub = ?')
        .get(endpoint, user) as unknown as SubRow | undefined;
    return r ? toSub(r) : null;
}

function sql_subsOf(user: string): PushSub[] {
    tables();
    return (db.prepare('SELECT * FROM push_subscriptions WHERE user_sub = ?').all(user) as unknown as SubRow[]).map(
        toSub
    );
}

function sql_deleteSub(user: string, endpoint: string) {
    tables();
    db.prepare('DELETE FROM push_subscriptions WHERE endpoint = ? AND user_sub = ?').run(endpoint, user);
}

function sql_dropEndpoint(endpoint: string) {
    tables();
    db.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?').run(endpoint);
}

function sql_markSent(endpoint: string) {
    tables();
    db.prepare('UPDATE push_subscriptions SET last_sent = ? WHERE endpoint = ?').run(Date.now(), endpoint);
}

function sql_subscribedOwners(): string[] {
    tables();
    return (db.prepare('SELECT DISTINCT user_sub FROM push_subscriptions').all() as { user_sub: string }[]).map(
        (r) => r.user_sub
    );
}

/** Where subscriptions live: the kit's table, or the app's own store (usePushStore). */
export interface PushStore {
    saveSub(user: string, s: { endpoint: string; p256dh: string; auth: string; details: boolean }): void;
    getSub(user: string, endpoint: string): PushSub | null;
    subsOf(user: string): PushSub[];
    deleteSub(user: string, endpoint: string): void;
    /** The push service said the endpoint is gone: forget it for every owner */
    dropEndpoint(endpoint: string): void;
    markSent(endpoint: string): void;
    subscribedOwners(): string[];
}

/** The kit's own store (its table): what usePushStore() replaces. */
export const sqlPushStore: PushStore = {
    saveSub: sql_saveSub,
    getSub: sql_getSub,
    subsOf: sql_subsOf,
    deleteSub: sql_deleteSub,
    dropEndpoint: sql_dropEndpoint,
    markSent: sql_markSent,
    subscribedOwners: sql_subscribedOwners,
};
let store: PushStore = sqlPushStore;

/** Before the first request: the app's own subscription store instead of the kit's table. */
export function usePushStore(s: PushStore) {
    store = s;
}

export const saveSub: PushStore['saveSub'] = (user, s) => store.saveSub(user, s);
export const getSub: PushStore['getSub'] = (user, endpoint) => store.getSub(user, endpoint);
export const subsOf: PushStore['subsOf'] = (user) => store.subsOf(user);
export const deleteSub: PushStore['deleteSub'] = (user, endpoint) => store.deleteSub(user, endpoint);
export const dropEndpoint: PushStore['dropEndpoint'] = (endpoint) => store.dropEndpoint(endpoint);
export const markSent: PushStore['markSent'] = (endpoint) => store.markSent(endpoint);
/** Owners with at least one browser: who a scheduled reminder can reach (with launcher.ts's links). */
export const subscribedOwners: PushStore['subscribedOwners'] = () => store.subscribedOwners();
