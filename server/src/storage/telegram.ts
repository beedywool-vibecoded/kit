// Telegram, per account: a user account the person signs into this app once (phone number, the code
// Telegram sends, then the password when two-step verification is on). The session is sealed in the
// database (`telegram:<sub>`, never sent to the browser) and is what keeps the account connected.
// TELEGRAM_API_ID and TELEGRAM_API_HASH (my.telegram.org) say this server may use Telegram; without
// them the option says it is not set up. The client behind it is replaceable (telegramClients.create):
// the tests put a fake there. An app keeps its files as documents in a private channel it makes in
// that account (named after the app, found again when the same account signs in again):
// telegramFiles() hands the app's storage code the client and that channel; useTelegram() any
// other call, with Telegram's errors said for people.
import { app } from '../config.ts';
import { addColumns, db } from '../db.ts';
import { devAllowed } from '../dev.ts';
import { rateLimit } from '../http/rate-limit.ts';
import { fail } from '../fail.ts';
import { sealText, unsealText } from './secret.ts';
import { tgError, type TgChannel, type TgClient, type TgFactory, type TgUser } from './telegram-client.ts';

const apiId = () => Number(process.env.TELEGRAM_API_ID?.trim() || 0);
const apiHash = () => process.env.TELEGRAM_API_HASH?.trim() ?? '';

export const telegramConfigured = () => Number.isInteger(apiId()) && apiId() > 0 && Boolean(apiHash());

let ready = false;
function tables() {
    if (ready) return;
    ready = true;
    db.exec(`
CREATE TABLE IF NOT EXISTS storage_telegram (
  owner TEXT PRIMARY KEY,
  session TEXT NOT NULL,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  username TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  connected INTEGER NOT NULL,
  broken INTEGER NOT NULL DEFAULT 0
);
`);
    addColumns('storage_telegram', { channel_id: 'TEXT', channel_hash: 'TEXT', channel_title: 'TEXT' });
}

interface Row {
    owner: string;
    session: string;
    user_id: string;
    name: string;
    username: string;
    phone: string;
    connected: number;
    broken: number;
    channel_id: string | null;
    channel_hash: string | null;
    channel_title: string | null;
}

function rowOf(owner: string) {
    tables();
    return db.prepare('SELECT * FROM storage_telegram WHERE owner = ?').get(owner) as Row | undefined;
}

// ---- The client: GramJS, or what the tests put here ----

export const telegramClients: { create: TgFactory } = {
    create: async (session) => {
        const { gramjsFactory } = await import('./gramjs.ts');
        return gramjsFactory(apiId(), apiHash())(session);
    },
};

// Local screenshots only: a fake Telegram (testing/fake-telegram.ts) with TELEGRAM_FAKE=1, on a
// development server only (dev.ts)
if (process.env.TELEGRAM_FAKE === '1' && devAllowed()) {
    const fake = import('../testing/fake-telegram.ts').then((m) => m.fakeTelegram(m.DEMO_ACCOUNTS).create);
    telegramClients.create = async (session) => (await fake)(session);
    console.warn('telegram: TELEGRAM_FAKE=1, a fake Telegram answers (local testing only)');
}

// Whether signing in makes the app's private channel (an app that keeps its files elsewhere on the
// account, Cadence's music in Saved Messages, turns it off: no channel appears in Telegram)
let withChannel = true;

/**
 * `channelAbout`: what the app's channel says about itself in Telegram (default "<App>’s files.").
 * `channel: false`: no channel is made at sign-in (telegramFiles() still makes one if ever called).
 */
export async function configureTelegram(opts: { channelAbout?: () => string; channel?: boolean }) {
    if (opts.channel !== undefined) withChannel = opts.channel;
    if (opts.channelAbout) (await import('./gramjs.ts')).setChannelAbout(opts.channelAbout);
}

/** Connected accounts' clients, kept while used; closed after a while without use. */
const live = new Map<string, { c: Promise<TgClient>; used: number }>();
const IDLE = 10 * 60_000;

function drop(owner: string) {
    const e = live.get(owner);
    live.delete(owner);
    void e?.c.then((c) => c.close()).catch(() => undefined);
}

const ENDED =
    /^(AUTH_KEY_UNREGISTERED|AUTH_KEY_INVALID|AUTH_KEY_DUPLICATED|SESSION_REVOKED|SESSION_EXPIRED|USER_DEACTIVATED(_BAN)?)$/;

const waitText = (s: number) => (s >= 90 ? `${Math.ceil(s / 60)} minutes` : `${Math.max(1, s)} seconds`);

/** Telegram's error, written for people (and the account marked broken when Telegram ended the session). */
export function asFail(owner: string | null, e: unknown): Error {
    if ((e as { status?: number })?.status) return e as Error;
    const m = tgError(e);
    if (owner && ENDED.test(m)) {
        tables();
        db.prepare('UPDATE storage_telegram SET broken = 1 WHERE owner = ?').run(owner);
        drop(owner);
        return fail(409, 'Telegram ended this app’s session: connect it again in Settings.', 'telegram_broken');
    }
    if (/^FLOOD(_PREMIUM)?_WAIT/.test(m)) {
        const s = Number((e as { seconds?: unknown }).seconds) || Number(/(\d+)$/.exec(m)?.[1]) || 60;
        return fail(429, `Telegram asks to wait ${waitText(s)}.`, 'telegram_flood');
    }
    if (m === 'MESSAGE_ID_INVALID') return fail(404, 'This file is no longer on Telegram.', 'telegram_missing');
    console.error('telegram:', e);
    return fail(502, 'Telegram is not responding, try again in a moment.', 'telegram_error');
}

const notConnected = () => fail(409, 'Telegram is not connected: connect it in Settings.', 'telegram_not_connected');

/** The connected account's client (sealed session, kept while used). */
async function clientOf(owner: string): Promise<TgClient> {
    const r = rowOf(owner);
    if (!r || !telegramConfigured()) throw notConnected();
    if (r.broken)
        throw fail(409, 'Telegram ended this app’s session: connect it again in Settings.', 'telegram_broken');
    let e = live.get(owner);
    if (!e) {
        const session = unsealText(`telegram:${owner}`, r.session);
        if (!session) throw notConnected();
        const c = telegramClients.create(session);
        e = { c, used: Date.now() };
        live.set(owner, e);
        c.catch(() => live.get(owner)?.c === c && live.delete(owner));
    }
    e.used = Date.now();
    try {
        return await e.c;
    } catch (err) {
        throw asFail(owner, err);
    }
}

const knownChannel = (r: Row): TgChannel | null =>
    r.channel_id && r.channel_hash
        ? { id: r.channel_id, hash: r.channel_hash, title: r.channel_title ?? app().appName }
        : null;

/** The client and the app's channel, for the backend (made on first use when sign-in couldn't). */
export async function telegramFiles(owner: string): Promise<{ c: TgClient; ch: TgChannel }> {
    const c = await clientOf(owner);
    const r = rowOf(owner)!;
    const known = knownChannel(r);
    if (known) return { c, ch: known };
    try {
        const ch = await c.channel(null);
        db.prepare(
            'UPDATE storage_telegram SET channel_id = ?, channel_hash = ?, channel_title = ? WHERE owner = ?'
        ).run(ch.id, ch.hash, ch.title, owner);
        return { c, ch };
    } catch (e) {
        throw asFail(owner, e);
    }
}

/**
 * Any other call on the connected account's client (`c.raw` is GramJS's TelegramClient): Telegram's
 * errors come back said for people, and a session Telegram ended marks the connection broken.
 */
export async function useTelegram<T>(owner: string, fn: (c: TgClient) => Promise<T>): Promise<T> {
    const c = await clientOf(owner);
    try {
        return await fn(c);
    } catch (e) {
        throw asFail(owner, e);
    }
}

/** Accounts with a working connection (background jobs). */
export function telegramOwners(): string[] {
    tables();
    return (db.prepare('SELECT owner FROM storage_telegram WHERE broken = 0').all() as { owner: string }[]).map(
        (r) => r.owner
    );
}

// ---- Signing in: the phone number, the code, the password when two-step verification is on ----

const logins = new Map<string, { c: TgClient; phone: string; hash: string; step: 'code' | 'password'; at: number }>();
const LOGIN_TTL = 10 * 60_000;

function endLogin(owner: string) {
    const l = logins.get(owner);
    logins.delete(owner);
    void l?.c.close().catch(() => undefined);
}

setInterval(() => {
    const now = Date.now();
    for (const [owner, l] of logins) if (now - l.at > LOGIN_TTL) endLogin(owner);
    for (const [owner, e] of live) if (now - e.used > IDLE) drop(owner);
}, 60_000).unref();

function loginFail(e: unknown): Error {
    switch (tgError(e)) {
        case 'PHONE_NUMBER_INVALID':
            return fail(400, 'Unknown number: add the country code, like +33 6 12 34 56 78.', 'telegram_phone');
        case 'PHONE_NUMBER_BANNED':
            return fail(400, 'Telegram has banned this number.', 'telegram_phone');
        case 'PHONE_NUMBER_UNOCCUPIED':
            return fail(400, 'No Telegram account uses this number.', 'telegram_phone');
        case 'PHONE_CODE_INVALID':
        case 'PHONE_CODE_EMPTY':
            return fail(400, 'Wrong code: check it and try again.', 'telegram_code');
        case 'PHONE_CODE_EXPIRED':
            return fail(400, 'This code expired: ask for a new one.', 'telegram_code_expired');
        case 'PASSWORD_HASH_INVALID':
            return fail(400, 'Wrong password.', 'telegram_password');
        default:
            return asFail(null, e);
    }
}

function pending(owner: string, step: 'code' | 'password') {
    const l = logins.get(owner);
    if (!l || l.step !== step || Date.now() - l.at > LOGIN_TTL)
        throw fail(409, 'This sign-in expired: start again.', 'telegram_login_gone');
    return l;
}

const unconfigured = () =>
    fail(404, 'Telegram is not set up on this server (TELEGRAM_API_ID, TELEGRAM_API_HASH).', 'telegram_unconfigured');

/** Each call texts a login code: limited per account and per number (nobody gets flooded with codes,
 *  and Telegram doesn't ban the app's API id for it). */
export const codeLimits = {
    account: rateLimit({ max: 5, windowMs: 15 * 60_000, code: 'telegram_too_many' }),
    phone: rateLimit({ max: 5, windowMs: 60 * 60_000, code: 'telegram_too_many' }),
};

export async function telegramSendCode(owner: string, raw: unknown) {
    if (!telegramConfigured()) throw unconfigured();
    const phone = typeof raw === 'string' ? raw.replace(/[\s().-]/g, '') : '';
    if (!/^\+?\d{6,15}$/.test(phone))
        throw fail(400, 'Type the phone number with its country code, like +33 6 12 34 56 78.', 'telegram_phone');
    codeLimits.account.hit(owner);
    codeLimits.phone.hit(phone.replace(/^\+/, ''));
    endLogin(owner);
    let c: TgClient;
    try {
        c = await telegramClients.create('');
    } catch (e) {
        throw asFail(null, e);
    }
    try {
        const r = await c.sendCode(phone);
        logins.set(owner, { c, phone, hash: r.hash, step: 'code', at: Date.now() });
        return { step: 'code' as const, viaApp: r.viaApp };
    } catch (e) {
        void c.close().catch(() => undefined);
        throw loginFail(e);
    }
}

export async function telegramSignIn(owner: string, raw: unknown) {
    const l = pending(owner, 'code');
    const code = typeof raw === 'string' ? raw.replace(/\D/g, '') : '';
    if (!code) throw fail(400, 'Type the code Telegram sent you.', 'telegram_code');
    let user: TgUser | null;
    try {
        user = await l.c.signIn(l.phone, l.hash, code);
    } catch (e) {
        throw loginFail(e);
    }
    if (!user) {
        l.step = 'password';
        l.at = Date.now();
        const hint = await l.c.passwordHint().catch(() => '');
        return { step: 'password' as const, hint };
    }
    return finishLogin(owner, l.c, user);
}

export async function telegramPassword(owner: string, raw: unknown) {
    const l = pending(owner, 'password');
    if (typeof raw !== 'string' || !raw) throw fail(400, 'Type your Telegram password.', 'telegram_password');
    let user: TgUser;
    try {
        user = await l.c.checkPassword(raw);
    } catch (e) {
        throw loginFail(e);
    }
    return finishLogin(owner, l.c, user);
}

/** Signed in: the channel is found again (same account) or made, the session is sealed and kept, and
 *  any session this account had before ends. */
async function finishLogin(owner: string, c: TgClient, user: TgUser) {
    logins.delete(owner);
    const old = rowOf(owner);
    let ch: TgChannel | null = null;
    try {
        if (withChannel) ch = await c.channel(old && old.user_id === user.id ? knownChannel(old) : null);
    } catch (e) {
        void c.close().catch(() => undefined);
        throw asFail(null, e);
    }
    const prev = live.get(owner);
    live.delete(owner);
    void prev?.c.then(async (p) => (await p.logOut().catch(() => undefined), await p.close())).catch(() => undefined);
    db.prepare(
        `INSERT OR REPLACE INTO storage_telegram (owner, session, user_id, name, username, phone, connected, broken, channel_id, channel_hash, channel_title)
     VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`
    ).run(
        owner,
        sealText(`telegram:${owner}`, c.session()),
        user.id,
        user.name,
        user.username,
        user.phone,
        Date.now(),
        ch?.id ?? null,
        ch?.hash ?? null,
        ch?.title ?? null
    );
    live.set(owner, { c: Promise.resolve(c), used: Date.now() });
    return { step: 'done' as const, telegram: telegramStatus(owner) };
}

/** Logs the session out at Telegram (best effort) and forgets it. */
export async function telegramDisconnect(owner: string) {
    endLogin(owner);
    const r = rowOf(owner);
    if (!r) return;
    try {
        const c = await Promise.race([
            clientOf(owner),
            new Promise<never>((_, no) => setTimeout(() => no(new Error('slow')), 15_000).unref()),
        ]);
        await c.logOut().catch(() => undefined);
        await c.close().catch(() => undefined);
    } catch {
        // Telegram unreachable: the session is forgotten here all the same
    }
    live.delete(owner);
    db.prepare('DELETE FROM storage_telegram WHERE owner = ?').run(owner);
}

/** "+336•••••78": enough to recognise it. */
export const maskPhone = (p: string) => {
    const d = p.replace(/\D/g, '');
    if (d.length < 6) return d ? `+${d}` : '';
    return `+${d.slice(0, 3)}${'•'.repeat(d.length - 5)}${d.slice(-2)}`;
};

/** What Settings shows of the connected account; never the session. */
export interface TelegramStatus {
    name: string;
    username: string;
    phone: string;
    /** The private channel the files go in ('' when the app makes none). */
    channel: string;
    error: string | null;
}

export function telegramStatus(owner: string): TelegramStatus | null {
    const r = rowOf(owner);
    if (!r) return null;
    return {
        name: r.name,
        username: r.username,
        phone: maskPhone(r.phone),
        channel: r.channel_title ?? (withChannel ? app().appName : ''),
        error: r.broken ? 'Telegram ended this app’s session: connect it again.' : null,
    };
}
