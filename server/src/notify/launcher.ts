// Notifications through the Launcher (launcher docs/notifications.md). An account that linked this
// app from the installed Launcher has a key here; its notifications are then posted to the
// Launcher's relay, which shows them as the Launcher's own and opens the app inside it. Without a
// link nothing changes: the app pushes to the account's browsers itself (send.ts).
//
// The relay is always LAUNCHER_ORIGIN from this server's own environment: a key comes from a
// browser, an address never does, so the server can't be made to post anywhere else.
import { app } from '../config.ts';
import { db } from '../db.ts';
import { launcherOrigin } from '../http/headers.ts';
import type { Notice, PushPayload } from './send.ts';

export { launcherOrigin };

let ready = false;
function tables() {
    if (ready) return;
    ready = true;
    db.exec(`
CREATE TABLE IF NOT EXISTS launcher_links (
  key TEXT PRIMARY KEY,
  owner TEXT NOT NULL,
  details INTEGER NOT NULL DEFAULT 0,
  created INTEGER NOT NULL
);
`);
}

interface LinkRow {
    key: string;
    owner: string;
    details: number;
}

export const isKey = (v: unknown): v is string => typeof v === 'string' && /^[\w-]{20,100}$/.test(v);

/** A device of this account linked the app (one key per device; linking again replaces nothing). */
export function addLauncherLink(owner: string, key: string) {
    tables();
    db.prepare(
        'INSERT INTO launcher_links (key, owner, details, created) VALUES (?, ?, 0, ?) ON CONFLICT(key) DO UPDATE SET owner = excluded.owner'
    ).run(key, owner, Date.now());
}

export function launcherLinks(owner: string): { key: string; details: boolean }[] {
    tables();
    return (
        db.prepare('SELECT key, owner, details FROM launcher_links WHERE owner = ?').all(owner) as unknown as LinkRow[]
    ).map((r) => ({ key: r.key, details: Boolean(r.details) }));
}

/** Sent through the Launcher: the account has a link and this server knows its Launcher. */
export const viaLauncher = (owner: string) => Boolean(launcherOrigin()) && launcherLinks(owner).length > 0;

export function setLauncherDetails(owner: string, details: boolean) {
    tables();
    db.prepare('UPDATE launcher_links SET details = ? WHERE owner = ?').run(details ? 1 : 0, owner);
}

export function removeLauncherLinks(owner: string) {
    tables();
    db.prepare('DELETE FROM launcher_links WHERE owner = ?').run(owner);
}

function dropKey(key: string) {
    tables();
    db.prepare('DELETE FROM launcher_links WHERE key = ?').run(key);
}

// Replaceable by the tests: HTTP status of the relay (0 when it can't be reached)
export const relayer = {
    async post(url: string, key: string, payload: PushPayload): Promise<number> {
        try {
            const r = await fetch(url, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
                body: JSON.stringify(payload),
                signal: AbortSignal.timeout(10_000),
            });
            return r.status;
        } catch {
            return 0;
        }
    },
};

/** One payload to one linked Launcher (its key); an unlinked one (410) is forgotten. For an app that
 *  builds each recipient's payload itself (Lock: one recipient per key, beside its browsers). */
export async function relayToKey(key: string, payload: PushPayload): Promise<number> {
    const origin = launcherOrigin();
    if (!origin) return 0;
    const status = await relayer.post(`${origin}/api/relay`, key, payload);
    if (status === 410) dropKey(key);
    else if (!(status >= 200 && status < 300)) console.warn(`launcher relay answered ${status}`);
    return status;
}

/** One notification to every Launcher this account linked; an unlinked one (410) is forgotten. */
export async function relayToLauncher(owner: string, n: Notice): Promise<number[]> {
    if (!launcherOrigin()) return [];
    return Promise.all(
        launcherLinks(owner).map((l) =>
            relayToKey(
                l.key,
                l.details
                    ? {
                          title: n.title.slice(0, 80) || app().appName,
                          body: n.body.slice(0, 200) || n.neutral,
                          tag: n.tag,
                          url: n.url,
                      }
                    : { title: app().appName, body: n.neutral, tag: n.tag, url: n.url }
            )
        )
    );
}

/** Owners linked to a Launcher: reachable even with no browser subscription of their own. */
export function linkedOwners(): string[] {
    tables();
    return (db.prepare('SELECT DISTINCT owner FROM launcher_links').all() as { owner: string }[]).map((r) => r.owner);
}
