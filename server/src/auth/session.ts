// Sign-in and sessions. BlackLight SSO only (SSO_ISSUER); access is limited to the allowlist and
// ADMINS (users.ts), plus whoever the app's hooks let in (an invite link, a guest of something
// shared). The session is a random token in an HttpOnly cookie, kept 90 days in the database.
// AUTH=none (development, or an app with no accounts) signs every request in as one local admin
// account instead: never set it on a server that others can reach. With AUTH=none on a development
// server (dev.ts), /auth/dev/as?user=ben acts as another made-up account (dev-ben, ben@dev.test) in
// this browser, to try sharing with two people; ?user= alone goes back to the local account.
import { randomBytes } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { NextFunction, Request, Response } from 'express';
import { app, msg } from '../config.ts';
import { db } from '../db.ts';
import { devAllowed } from '../dev.ts';
import { Sso, SsoError, type SsoUser } from './sso.ts';
import { isAllowed, upsertUser, userBySub, type User } from './users.ts';

declare module 'express-serve-static-core' {
    interface Request {
        user?: User;
    }
}

/** What an app changes in sign-in without editing the kit. */
export interface AuthOptions {
    /** AUTH=none is honoured (default true). Off: the app always asks for BlackLight. */
    allowNoAuth?: boolean;
    /** Lets in someone off the allowlist at sign-in (an invite link in `next`): true lets them in. */
    admit?: (user: SsoUser, next: string) => boolean;
    /** Off the allowlist but sharing something (a trip, a box): signed in as a guest (req.user.guest). */
    guest?: (user: { email: string; emailVerified?: boolean }) => boolean;
    /** Where a guest lands after sign-in (default: where they were going). */
    guestLanding?: string;
    /** After every sign-in (accept pending e-mail invites, adopt data…). */
    onSignIn?: (user: User) => void;
    /** The account as the app shows it (a name chosen in the app instead of BlackLight's). */
    decorateUser?: (user: User) => User;
    /** After sign-out (close the account's live connections…). */
    onLogout?: (req: Request) => void;
    /** More fields of GET /api/session (Forge: the account's language), read with the signed-in account. */
    sessionExtras?: (req: Request, user: User | null) => Record<string, unknown>;
}

let hooks: AuthOptions = {};

/** Called by createServer() with the app's auth options. */
export function configureAuth(opts: AuthOptions = {}) {
    hooks = opts;
}

const cookie = () => `${app().appId}_session`;
const devCookie = () => `${app().appId}_dev_as`;
const TTL = 90 * 24 * 3600 * 1000;

let instance: Sso<{ next: string; popup?: boolean }> | null = null;

/** The app's BlackLight client (made on first use, after defineApp(): its client id is the app's id). */
export const sso = new Proxy({} as Sso<{ next: string; popup?: boolean }>, {
    get(_t, prop) {
        instance ??= new Sso<{ next: string; popup?: boolean }>();
        const v = Reflect.get(instance, prop, instance) as unknown;
        return typeof v === 'function' ? v.bind(instance) : v;
    },
    set(_t, prop, value) {
        instance ??= new Sso<{ next: string; popup?: boolean }>();
        return Reflect.set(instance, prop, value, instance);
    },
});

export const noAuth = () => hooks.allowNoAuth !== false && process.env.AUTH === 'none';
const LOCAL: User = { sub: 'local', email: '', name: 'You', picture: '', admin: true };

const devUsers = () => noAuth() && devAllowed();
const DEV_NAME = /^[a-z][a-z0-9-]{0,19}$/;
const devUser = (name: string): User => ({
    sub: `dev-${name}`,
    email: `${name}@dev.test`,
    name: name.charAt(0).toUpperCase() + name.slice(1),
    picture: '',
    admin: false,
});

/** A cookie of the request; takes the bare request so a WebSocket upgrade signs in the same way. */
export function readCookie(req: IncomingMessage, name = cookie()): string | undefined {
    const raw = req.headers.cookie ?? '';
    for (const part of raw.split(';')) {
        const [k, ...v] = part.trim().split('=');
        if (k === name) return decodeURIComponent(v.join('='));
    }
    return undefined;
}

// AUTH=none: the local account gets a row once, so what others see of it (a shared item) can name it
let localKnown = false;

export function currentUser(req: IncomingMessage): User | null {
    const decorate = (u: User) => (hooks.decorateUser ? hooks.decorateUser(u) : u);
    if (noAuth()) {
        if (!localKnown) {
            localKnown = true;
            if (!userBySub(LOCAL.sub)) upsertUser({ ...LOCAL, name: 'Local account' });
        }
        const as = devUsers() ? readCookie(req, devCookie()) : undefined;
        return decorate(as && DEV_NAME.test(as) ? devUser(as) : LOCAL);
    }
    const token = readCookie(req);
    if (!token) return null;
    const row = db.prepare('SELECT expires, user_sub FROM sessions WHERE token = ?').get(token) as
        | { expires: number; user_sub: string }
        | undefined;
    if (!row || row.expires <= Date.now()) return null;
    const u = userBySub(row.user_sub);
    if (!u) return null;
    // Taken off the allowlist: the session stops working at the next request, unless it still shares something
    if (isAllowed({ ...u, emailVerified: true })) return decorate(u);
    return hooks.guest?.(u) ? decorate({ ...u, guest: true }) : null;
}

/** The account behind an API token (auth/tokens.ts): still allowed in, as the app shows it. */
export function tokenUser(sub: string): User | null {
    const decorate = (u: User) => (hooks.decorateUser ? hooks.decorateUser(u) : u);
    if (noAuth()) {
        if (sub === LOCAL.sub) return decorate(LOCAL);
        if (!devUsers() || !sub.startsWith('dev-')) return null;
        const u = userBySub(sub);
        return u ? decorate({ ...u, admin: false }) : null;
    }
    const u = userBySub(sub);
    return u && isAllowed({ ...u, emailVerified: true }) ? decorate(u) : null;
}

/**
 * Which sign-in this request belongs to, as a mark that changes with every new sign-in and says
 * nothing of the token (what is kept "until I next sign in" ends when it changes). AUTH=none: one mark.
 */
export function sessionMark(req: IncomingMessage): string | null {
    if (noAuth()) return 'local';
    const token = readCookie(req);
    if (!token) return null;
    const row = db.prepare('SELECT created FROM sessions WHERE token = ?').get(token) as
        | { created: number }
        | undefined;
    return row ? String(row.created) : null;
}

// Inside the Launcher the app is a frame, and the BlackLight page refuses to be framed: sign-in
// then runs in a popup (launcher docs/embedding.md). The popup gets a one-time code instead of a
// cookie (a cookie set there would land outside the frame's storage partition) and hands it to
// the frame, which trades it at /auth/exchange for a partitioned cookie of its own.
const CODE_TTL = 60_000;
const codes = new Map<string, { sub: string; expires: number }>();

function openSession(req: Request, res: Response, sub: string, framed = false) {
    const token = randomBytes(32).toString('base64url');
    db.prepare('INSERT INTO sessions (token, created, expires, agent, user_sub) VALUES (?, ?, ?, ?, ?)').run(
        token,
        Date.now(),
        Date.now() + TTL,
        String(req.headers['user-agent'] ?? '').slice(0, 200),
        sub
    );
    const secure = req.secure || req.headers['x-forwarded-proto'] === 'https';
    // A frame's cookie must be SameSite=None (sent to a frame on another site), Secure and
    // Partitioned (kept in the Launcher's partition); opened directly, the usual Lax cookie
    const attrs = framed ? 'SameSite=None; Secure; Partitioned' : `SameSite=Lax${secure ? '; Secure' : ''}`;
    res.setHeader('Set-Cookie', `${cookie()}=${token}; Path=/; HttpOnly; ${attrs}; Max-Age=${TTL / 1000}`);
}

/** The popup's last page: hands the result to the frame that opened it, then closes. */
function popupPage(
    res: Response,
    message: { type: 'login-code'; code: string } | { type: 'login-error'; message: string }
) {
    const nonce = randomBytes(16).toString('base64');
    res.setHeader(
        'Content-Security-Policy',
        `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; base-uri 'none'; frame-ancestors 'none'`
    );
    res.setHeader('Cache-Control', 'no-store');
    const data = JSON.stringify(message).replace(/</g, '\\u003c');
    const esc = (t: string) => t.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
    res.type('html').send(
        `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(msg('auth.signingIn'))}</title>` +
            `<style nonce="${nonce}">p{font:15px system-ui;padding:24px}</style><p>${esc(msg(message.type === 'login-code' ? 'auth.popupDone' : 'auth.popupFailed'))}</p>` +
            `<script nonce="${nonce}">try{opener&&opener.postMessage(${data},location.origin)}finally{close()}</script>`
    );
}

/** POST /auth/exchange { code }: the frame trades the popup's one-time code for its session. */
export function exchangeCode(req: Request, res: Response) {
    const code = typeof req.body?.code === 'string' ? req.body.code : '';
    const entry = codes.get(code);
    codes.delete(code);
    if (!entry || entry.expires < Date.now()) {
        res.status(400).json({ detail: msg('auth.expired') });
        return;
    }
    openSession(req, res, entry.sub, true);
    res.json({ ok: true });
}

// Back in the app after sign-in: a local path only
export const safeNext = (v: unknown) => (typeof v === 'string' && /^\/(?!\/)[\w\-./?=&%#]*$/.test(v) ? v : '/');

export async function ssoLogin(req: Request, res: Response) {
    try {
        res.redirect(
            await sso.begin('/auth/callback', { next: safeNext(req.query.next), popup: req.query.popup === '1' })
        );
    } catch (e) {
        res.redirect(`/?login_error=${encodeURIComponent(e instanceof Error ? e.message : msg('auth.unavailable'))}`);
    }
}

export async function ssoCallback(req: Request, res: Response) {
    const q = new URL(req.originalUrl, 'http://local').searchParams;
    let popup = false;
    try {
        const { user, data } = await sso.finish(q);
        popup = Boolean(data.popup);
        const allowed = isAllowed(user) || Boolean(hooks.admit?.(user, data.next));
        const guest = !allowed && Boolean(hooks.guest?.(user));
        if (!allowed && !guest) {
            const who = user.email || user.sub;
            if (popup) return popupPage(res, { type: 'login-error', message: msg('auth.noAccess', { who }) });
            res.redirect(`/?denied=${encodeURIComponent(who)}`);
            return;
        }
        upsertUser(user);
        const known = userBySub(user.sub);
        if (known) hooks.onSignIn?.(known);
        openSession(req, res, user.sub);
        if (popup) {
            const now = Date.now();
            for (const [k, v] of codes) if (v.expires < now) codes.delete(k);
            const code = randomBytes(32).toString('base64url');
            codes.set(code, { sub: user.sub, expires: now + CODE_TTL });
            // The usual cookie is set too: on Android the "popup" opened from an installed Launcher is a
            // Chrome tab with no opener, so the message never arrives. With the Launcher on the same site
            // as the app, storage isn't partitioned and the frame, which polls /api/session meanwhile,
            // sees this cookie
            return popupPage(res, { type: 'login-code', code });
        }
        res.redirect(guest && hooks.guestLanding ? hooks.guestLanding : data.next);
    } catch (e) {
        const text0 = e instanceof SsoError || e instanceof Error ? e.message : msg('auth.failed');
        const text = text0 === 'cancelled' ? msg('auth.cancelled') : text0;
        // A failure before the state was read: begin()'s data still says whether it was a popup
        const known = e instanceof SsoError && (e.data as { popup?: boolean } | undefined)?.popup;
        if (popup || known) return popupPage(res, { type: 'login-error', message: text });
        res.redirect(`/?login_error=${encodeURIComponent(text)}`);
    }
}

export async function logout(req: Request, res: Response) {
    const token = readCookie(req);
    if (token) db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
    hooks.onLogout?.(req);
    // Both cookies: the direct one and the Launcher frame's partitioned one
    res.setHeader('Set-Cookie', [
        `${cookie()}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`,
        `${cookie()}=; Path=/; HttpOnly; SameSite=None; Secure; Partitioned; Max-Age=0`,
    ]);
    // Only this app signs out: the BlackLight account stays signed in for the other apps
    res.json({ ok: true, redirect: null });
}

/** GET /auth/dev/as?user=ben (AUTH=none on a development server, dev.ts): this browser acts as dev-ben. */
export function devAs(req: Request, res: Response) {
    if (!devUsers()) {
        res.status(404).json({ detail: msg('http.notFound') });
        return;
    }
    const name = typeof req.query.user === 'string' ? req.query.user.trim().toLowerCase() : '';
    if (name && !DEV_NAME.test(name)) {
        res.status(400).json({ detail: msg('auth.devName') });
        return;
    }
    if (name) {
        const u = devUser(name);
        upsertUser(u);
        hooks.onSignIn?.(u);
    }
    res.setHeader(
        'Set-Cookie',
        `${devCookie()}=${name}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${name ? 30 * 86400 : 0}`
    );
    res.redirect(safeNext(req.query.next));
}

/** GET /api/session: who is signed in, and how sign-in works on this server. */
export function sessionInfo(req: Request, res: Response) {
    const user = currentUser(req);
    res.json({
        loggedIn: Boolean(user),
        user,
        sso: sso.configured,
        noAuth: noAuth(),
        ssoAccount: sso.configured ? sso.page('/account') : null,
        ...hooks.sessionExtras?.(req, user),
    });
}

export function requireAuth(req: Request, res: Response, next: NextFunction) {
    const u = currentUser(req);
    if (u) {
        req.user = u;
        return next();
    }
    res.status(401).json({ detail: msg('auth.required') });
}

/** Everything but what is shared with guests: accounts of the allowlist only. */
export function requireMember(req: Request, res: Response, next: NextFunction) {
    if (req.user && !req.user.guest) return next();
    res.status(403).json({ detail: msg('auth.membersOnly') });
}

export function requireAdmin(req: Request, res: Response, next: NextFunction) {
    if (req.user?.admin) return next();
    res.status(403).json({ detail: msg('auth.adminsOnly') });
}
