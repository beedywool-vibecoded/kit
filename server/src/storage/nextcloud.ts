// Nextcloud, per account: the person types their server's address and signs in on Nextcloud's own
// page (Login Flow v2: https://docs.nextcloud.com/server/latest/developer_manual/client_apis/LoginFlow/).
// This server polls the flow until Nextcloud hands over a login and an app password made for this
// app, then keeps them sealed in the database (`nextcloud:<sub>`, never sent to the browser). No
// server setting is needed: any Nextcloud reachable on the internet works. Files live over WebDAV in
// a folder of the app's own (folder()): nextcloudFetch, nextcloudMkdir, nextcloudList and, for big
// files, nextcloudUploads (chunked upload v2) are what an app keeps its files with.
import type { Agent } from 'undici';
import { app } from '../config.ts';
import { jsonCapped, textCapped } from '../http/capped.ts';
import { db } from '../db.ts';
import { devAllowed } from '../dev.ts';
import { rateLimit } from '../http/rate-limit.ts';
import { assertPublicHost, BLOCKED, guardedLookup, parseServer } from './address.ts';
import { fail } from '../fail.ts';
import { sealText, unsealText } from './secret.ts';

/** The app's folder at the root of the person's files: the app's name. */
export const folder = () => app().appName;

// Development only (dev.ts: never in production, never on a server with real accounts
// outside the tests): http:// and local addresses, for a Nextcloud in Docker on this machine
export const allowLocal = () => process.env.NEXTCLOUD_ALLOW_LOCAL === '1' && devAllowed();

// Every connection to a person's server resolves its name through the guard: an address inside the
// network is refused at connect time, whatever the name answered when it was checked (DNS rebinding).
// undici is loaded on the first request: an app without Nextcloud doesn't need it installed
let agent: Agent | null = null;
export async function guarded(): Promise<Agent> {
    agent ??= new (await import('undici')).Agent({ connect: { lookup: guardedLookup } });
    return agent;
}

/** The most a JSON answer of Nextcloud's (login flow, the account) may weigh. */
const MAX_JSON = 256 * 1024;
/** The most a folder listing (PROPFIND) may weigh: thousands of entries. */
const MAX_LIST = 8 * 1024 * 1024;
const tooBig = () => fail(502, 'Nextcloud sent too much: try again in a moment.', 'nextcloud_error');

// Shown in the person's Nextcloud, under Security → Devices & sessions
const userAgent = () => `${app().appName} server`;

let ready = false;
function tables() {
    if (ready) return;
    ready = true;
    db.exec(`
CREATE TABLE IF NOT EXISTS storage_nextcloud (
  owner TEXT PRIMARY KEY,
  server TEXT NOT NULL,
  user_id TEXT NOT NULL,
  secret TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  connected INTEGER NOT NULL,
  broken INTEGER NOT NULL DEFAULT 0
);
`);
}

interface Row {
    owner: string;
    server: string;
    user_id: string;
    secret: string;
    name: string;
    email: string;
    connected: number;
    broken: number;
}

interface Creds {
    login: string;
    password: string;
}

function rowOf(owner: string) {
    tables();
    return db.prepare('SELECT * FROM storage_nextcloud WHERE owner = ?').get(owner) as Row | undefined;
}

const unreachable = () => fail(502, 'Nextcloud is not responding, try again in a moment.', 'nextcloud_unreachable');
const insideNetwork = () => fail(400, 'This address is not reachable from the internet.', 'address_invalid');

/** Whether a failed fetch was the guard refusing the address (the code sits somewhere in the causes). */
function blocked(e: unknown): boolean {
    for (let c = e, i = 0; c && i < 5; c = (c as { cause?: unknown }).cause, i++)
        if ((c as { code?: unknown }).code === BLOCKED) return true;
    return false;
}

/** A request to the person's server, through the outbound guard. Redirects are never followed: one
 *  could lead inside the network, and Nextcloud's APIs don't redirect. */
async function ncRequest(url: string, init: RequestInit = {}, timeout = 20_000): Promise<Response> {
    const u = new URL(url);
    if (u.protocol !== 'https:' && !(allowLocal() && u.protocol === 'http:'))
        throw fail(400, 'Use an https:// address.', 'address_invalid');
    if (!allowLocal()) await assertPublicHost(u.hostname);
    const headers = new Headers(init.headers);
    headers.set('user-agent', userAgent());
    const dispatcher = allowLocal() ? {} : { dispatcher: await guarded() };
    try {
        return await fetch(u, {
            ...init,
            headers,
            redirect: 'manual',
            signal: init.signal ?? AbortSignal.timeout(timeout),
            ...dispatcher,
        } as RequestInit);
    } catch (e) {
        if (init.signal?.aborted) throw e;
        if (blocked(e)) throw insideNetwork();
        throw unreachable();
    }
}

const basic = (c: Creds) => `Basic ${Buffer.from(`${c.login}:${c.password}`).toString('base64')}`;

/** The WebDAV address of `path` inside the app's folder (or `root`, another one at the top of the
 *  person's files); each part is encoded, ".." is refused. */
export function davUrl(server: string, userId: string, path = '', root = folder()): string {
    const parts = path.split('/').filter(Boolean);
    if (!root || root.includes('/') || [root, ...parts].some((p) => p === '.' || p === '..'))
        throw fail(400, 'Invalid path.', 'nextcloud_path');
    return [server, 'remote.php/dav/files', encodeURIComponent(userId), ...[root, ...parts].map(encodeURIComponent)]
        .join('/')
        .concat(path.endsWith('/') || !parts.length ? '/' : '');
}

// ---- Signing in: Login Flow v2 ----

interface Flow {
    server: string;
    token: string;
    started: number;
    state: 'waiting' | 'done' | 'failed';
    text: string;
    timer?: NodeJS.Timeout;
}

const flows = new Map<string, Flow>();
// Nextcloud keeps a flow 20 minutes
const FLOW_TTL = 20 * 60_000;
export const timing = { poll: 2_000 };

function endFlow(owner: string) {
    const f = flows.get(owner);
    if (f?.timer) clearTimeout(f.timer);
    flows.delete(owner);
}

/** Each start makes a request to the address typed: limited per account. */
export const startLimit = rateLimit({ max: 10, windowMs: 10 * 60_000, code: 'nextcloud_too_many' });

/** Starts the sign-in: the address is checked, Nextcloud opens a flow, the browser gets its page. */
export async function nextcloudStart(owner: string, raw: unknown): Promise<{ login: string }> {
    const server = parseServer(raw, allowLocal());
    startLimit.hit(owner);
    endFlow(owner);
    // Answered as 400s: the address is what's wrong
    const res = await ncRequest(`${server}/index.php/login/v2`, { method: 'POST' }).catch((e: { code?: string }) => {
        throw e.code === 'nextcloud_unreachable' ? fail(400, 'No Nextcloud answers at this address.', e.code) : e;
    });
    if (res.status === 404 || res.status === 405 || (res.status >= 300 && res.status < 400))
        throw fail(400, 'No Nextcloud found at this address.', 'nextcloud_not_found');
    if (!res.ok) throw fail(400, `Nextcloud answered ${res.status}: try again in a moment.`, 'nextcloud_error');
    const body = (await jsonCapped(res, MAX_JSON, () =>
        fail(400, 'No Nextcloud found at this address.', 'nextcloud_not_found')
    )) as { poll?: { token?: unknown }; login?: unknown } | null;
    const token = body?.poll?.token;
    const login = body?.login;
    if (typeof token !== 'string' || typeof login !== 'string' || !/^https?:\/\//i.test(login))
        throw fail(400, 'No Nextcloud found at this address.', 'nextcloud_not_found');
    const flow: Flow = { server, token, started: Date.now(), state: 'waiting', text: '' };
    flows.set(owner, flow);
    schedule(owner, flow);
    return { login };
}

function schedule(owner: string, flow: Flow) {
    flow.timer = setTimeout(() => void pollOnce(owner, flow), timing.poll);
    flow.timer.unref();
}

function failFlow(flow: Flow, text: string) {
    flow.state = 'failed';
    flow.text = text;
}

// The poll address is built from the checked server, not taken from Nextcloud's answer: the token
// never goes anywhere else
async function pollOnce(owner: string, flow: Flow) {
    if (flows.get(owner) !== flow || flow.state !== 'waiting') return;
    if (Date.now() - flow.started > FLOW_TTL) return failFlow(flow, 'This sign-in expired: start again.');
    let res: Response;
    try {
        res = await ncRequest(`${flow.server}/index.php/login/v2/poll`, {
            method: 'POST',
            headers: { 'content-type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({ token: flow.token }),
        });
    } catch {
        // A network hiccup: the flow is still there, try again
        return schedule(owner, flow);
    }
    if (flows.get(owner) !== flow) return;
    // 404 until the person granted access
    if (!res.ok) {
        await res.body?.cancel().catch(() => undefined);
        return schedule(owner, flow);
    }
    const body = (await jsonCapped(res, MAX_JSON, tooBig).catch(() => null)) as {
        loginName?: unknown;
        appPassword?: unknown;
    } | null;
    if (typeof body?.loginName !== 'string' || typeof body.appPassword !== 'string')
        return failFlow(flow, 'Nextcloud was not connected: try again.');
    try {
        await finish(owner, flow.server, { login: body.loginName, password: body.appPassword });
        flow.state = 'done';
    } catch (e) {
        failFlow(
            flow,
            (e as { status?: number }).status ? (e as Error).message : 'Nextcloud was not connected: try again.'
        );
    }
}

/** Who the account is, its app folder made, and the app password sealed (any previous one revoked). */
async function finish(owner: string, server: string, creds: Creds) {
    const me = await ncRequest(`${server}/ocs/v2.php/cloud/user?format=json`, {
        headers: { authorization: basic(creds), 'ocs-apirequest': 'true', accept: 'application/json' },
    });
    if (!me.ok) throw fail(502, 'Nextcloud refused the new app password: try again.', 'nextcloud_refused');
    const data = (
        (await jsonCapped(me, MAX_JSON, tooBig)) as {
            ocs?: { data?: { id?: unknown; displayname?: unknown; email?: unknown } };
        } | null
    )?.ocs?.data;
    const userId = typeof data?.id === 'string' && data.id ? data.id : creds.login;
    const folder = await ncRequest(davUrl(server, userId), {
        method: 'MKCOL',
        headers: { authorization: basic(creds) },
    });
    // 405: the folder is already there (connected before)
    if (!folder.ok && folder.status !== 405)
        throw fail(502, `Nextcloud refused the app’s folder (${folder.status}).`, 'nextcloud_folder');
    await revoke(owner);
    db.prepare(
        `INSERT OR REPLACE INTO storage_nextcloud (owner, server, user_id, secret, name, email, connected, broken)
     VALUES (?, ?, ?, ?, ?, ?, ?, 0)`
    ).run(
        owner,
        server,
        userId,
        sealText(`nextcloud:${owner}`, JSON.stringify(creds)),
        typeof data?.displayname === 'string' ? data.displayname : '',
        typeof data?.email === 'string' ? data.email : '',
        Date.now()
    );
}

export type FlowState =
    | { state: 'none' }
    | { state: 'waiting' }
    | { state: 'failed'; detail: string }
    | { state: 'done'; nextcloud: NextcloudStatus | null };

/** Where the sign-in is; a finished one is reported once, then forgotten. */
export function nextcloudFlow(owner: string): FlowState {
    const f = flows.get(owner);
    if (!f) return { state: 'none' };
    if (f.state === 'waiting') {
        if (Date.now() - f.started > FLOW_TTL) failFlow(f, 'This sign-in expired: start again.');
        else return { state: 'waiting' };
    }
    endFlow(owner);
    return f.state === 'done'
        ? { state: 'done', nextcloud: nextcloudStatus(owner) }
        : { state: 'failed', detail: f.text };
}

export const nextcloudCancel = (owner: string) => endFlow(owner);

// ---- The connection ----

function credsOf(owner: string, r: Row): Creds | null {
    const text = unsealText(`nextcloud:${owner}`, r.secret);
    if (!text) return null;
    try {
        const c = JSON.parse(text) as Partial<Creds>;
        return typeof c.login === 'string' && typeof c.password === 'string' ? (c as Creds) : null;
    } catch {
        return null;
    }
}

/** Deletes the app password at Nextcloud (best effort): the device disappears from the account. */
async function revoke(owner: string) {
    const r = rowOf(owner);
    const c = r && credsOf(owner, r);
    if (!r || !c) return;
    await ncRequest(
        `${r.server}/ocs/v2.php/core/apppassword`,
        { method: 'DELETE', headers: { authorization: basic(c), 'ocs-apirequest': 'true' } },
        10_000
    ).catch(() => undefined);
}

/** Revokes the app password and forgets it. Files already in the Nextcloud stay there. */
export async function nextcloudDisconnect(owner: string) {
    endFlow(owner);
    await revoke(owner);
    db.prepare('DELETE FROM storage_nextcloud WHERE owner = ?').run(owner);
}

const brokenText = 'Nextcloud refused access: connect it again.';
const brokenFail = () => fail(409, 'Nextcloud refused access: connect it again in Settings.', 'nextcloud_broken');

function connection(owner: string): { r: Row; c: Creds } {
    const r = rowOf(owner);
    const c = r && credsOf(owner, r);
    if (!r || !c) throw fail(409, 'Nextcloud is not connected: connect it in Settings.', 'nextcloud_not_connected');
    if (r.broken) throw brokenFail();
    return { r, c };
}

async function authedRequest(owner: string, url: string, c: Creds, init: RequestInit, timeout: number) {
    const headers = new Headers(init.headers);
    headers.set('authorization', basic(c));
    const res = await ncRequest(url, { ...init, headers }, timeout);
    if (res.status === 401) {
        db.prepare('UPDATE storage_nextcloud SET broken = 1 WHERE owner = ?').run(owner);
        throw brokenFail();
    }
    return res;
}

/**
 * A WebDAV call inside the app's folder with the account's app password, e.g.
 * nextcloudFetch(owner, 'notes/a.txt', { method: 'PUT', body }) or a GET with a Range header.
 * A 401 means the app password was revoked: the connection is marked broken. `root`: a sibling app's
 * folder instead (Boxes reads the saves Carry keeps in `Carry`).
 */
export async function nextcloudFetch(
    owner: string,
    path: string,
    init: RequestInit = {},
    timeout = 60_000,
    root?: string
): Promise<Response> {
    const { r, c } = connection(owner);
    return authedRequest(owner, davUrl(r.server, r.user_id, path, root), c, init, timeout);
}

/** The full WebDAV address of `path` in the app's folder (a MOVE's Destination header). */
export function nextcloudDestination(owner: string, path: string, root?: string): string {
    const { r } = connection(owner);
    return davUrl(r.server, r.user_id, path, root);
}

/** Makes a folder inside the app's folder, each missing level in turn: WebDAV won't PUT a file into
 *  a folder that isn't there. */
export async function nextcloudMkdir(owner: string, path: string): Promise<void> {
    let at = '';
    for (const part of path.split('/').filter(Boolean)) {
        at += `${part}/`;
        const res = await nextcloudFetch(owner, at, { method: 'MKCOL' });
        // 405: already there
        if (!res.ok && res.status !== 405)
            throw fail(502, `Nextcloud refused the folder (${res.status}).`, 'nextcloud_folder');
    }
}

/** What Settings shows of the connection; never the app password. */
export interface NextcloudStatus {
    /** The server without its scheme: "cloud.example.com". */
    server: string;
    user: string;
    name: string;
    email: string;
    connected: number;
    error: string | null;
}

export function nextcloudStatus(owner: string): NextcloudStatus | null {
    const r = rowOf(owner);
    if (!r) return null;
    return {
        server: r.server.replace(/^https?:\/\//, ''),
        user: r.user_id,
        name: r.name,
        email: r.email,
        connected: r.connected,
        error: r.broken ? brokenText : null,
    };
}

export interface NextcloudFile {
    /** The path inside the app's folder: "Backups/My song.verse.json". */
    path: string;
    name: string;
    size: number;
    modified: number;
}

/** Reads a PROPFIND answer, at most MAX_LIST bytes (backup/targets.ts, dropFolder). */
export const listingText = (res: Response) => textCapped(res, MAX_LIST, tooBig);

const tag = (xml: string, name: string) =>
    new RegExp(`<(?:[\\w-]+:)?${name}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[\\w-]+:)?${name}>`, 'i').exec(xml)?.[1] ?? '';

const unxml = (s: string) =>
    s.replace(/&(lt|gt|quot|apos|amp);/g, (_, e: string) => ({ lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' })[e]!);

/** The files of a folder inside the app's folder (PROPFIND, depth 1); none when it isn't there. */
export async function nextcloudList(owner: string, folder: string): Promise<NextcloudFile[]> {
    const res = await nextcloudFetch(owner, `${folder.replace(/\/+$/, '')}/`, {
        method: 'PROPFIND',
        headers: { depth: '1', 'content-type': 'application/xml' },
        body:
            '<?xml version="1.0"?><d:propfind xmlns:d="DAV:"><d:prop>' +
            '<d:getcontentlength/><d:getlastmodified/><d:resourcetype/></d:prop></d:propfind>',
    });
    if (res.status === 404) return [];
    if (res.status !== 207)
        throw fail(502, `Nextcloud answered ${res.status}: try again in a moment.`, 'nextcloud_error');
    const xml = await textCapped(res, MAX_LIST, tooBig);
    const out: NextcloudFile[] = [];
    for (const m of xml.matchAll(/<(?:[\w-]+:)?response(?:\s[^>]*)?>([\s\S]*?)<\/(?:[\w-]+:)?response>/gi)) {
        const part = m[1]!;
        if (/<(?:[\w-]+:)?collection\b/i.test(tag(part, 'resourcetype'))) continue;
        const href = unxml(tag(part, 'href'));
        const name = decodeURIComponent(href.replace(/\/+$/, '').split('/').pop() ?? '');
        if (!name) continue;
        out.push({
            path: `${folder.replace(/\/+$/, '')}/${name}`,
            name,
            size: Number(tag(part, 'getcontentlength')) || 0,
            modified: Date.parse(tag(part, 'getlastmodified')) || 0,
        });
    }
    return out.sort((a, b) => b.modified - a.modified);
}

/**
 * A call in the account's chunked upload area (chunked upload v2: remote.php/dav/uploads/<user>/<dir>,
 * then numbered chunks, then a MOVE of `<dir>/.file` to nextcloudDestination()): big files go up in
 * pieces, each one sent again under its number when it failed.
 */
export async function nextcloudUploads(
    owner: string,
    path: string,
    init: RequestInit = {},
    timeout = 60_000
): Promise<Response> {
    const { r, c } = connection(owner);
    const parts = path.split('/').filter(Boolean);
    if (!parts.length || parts.some((p) => p === '.' || p === '..')) throw fail(400, 'Invalid path.', 'nextcloud_path');
    const url = [
        r.server,
        'remote.php/dav/uploads',
        encodeURIComponent(r.user_id),
        ...parts.map(encodeURIComponent),
    ].join('/');
    return authedRequest(owner, url, c, init, timeout);
}

const spaceCache = new Map<string, { at: number; v: { used: number | null; limit: number | null } }>();

/**
 * The account's space for Settings (OCS cloud/user, read again after a minute): used bytes, and the
 * quota when the admin set one (a negative quota means none: the disk's free space isn't the
 * person's limit). Null when Nextcloud doesn't answer: the page never waits on it.
 */
export async function nextcloudSpace(owner: string): Promise<{ used: number | null; limit: number | null } | null> {
    const hit = spaceCache.get(owner);
    if (hit && Date.now() - hit.at < 60_000) return hit.v;
    try {
        const { r, c } = connection(owner);
        const res = await authedRequest(
            owner,
            `${r.server}/ocs/v2.php/cloud/user?format=json`,
            c,
            { headers: { 'ocs-apirequest': 'true', accept: 'application/json' } },
            8_000
        );
        if (!res.ok) return null;
        const q = (
            (await jsonCapped(res, MAX_JSON, tooBig)) as {
                ocs?: { data?: { quota?: { used?: unknown; total?: unknown; quota?: unknown } } };
            } | null
        )?.ocs?.data?.quota;
        const v = {
            used: typeof q?.used === 'number' ? q.used : null,
            limit: typeof q?.quota === 'number' && q.quota > 0 && typeof q.total === 'number' ? q.total : null,
        };
        spaceCache.set(owner, { at: Date.now(), v });
        return v;
    } catch {
        return null;
    }
}

/** Accounts with a working connection (background jobs). */
export function nextcloudOwners(): string[] {
    tables();
    return (db.prepare('SELECT owner FROM storage_nextcloud WHERE broken = 0').all() as { owner: string }[]).map(
        (r) => r.owner
    );
}
