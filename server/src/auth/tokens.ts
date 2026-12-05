// Personal API tokens (optional feature, off unless the app passes `tokens` to createServer): an
// account makes a token in Settings > Account, names it, picks what it may do (scopes the app
// declares), and pastes it into another app (Beacon). The token is shown once; only its SHA-256 is
// kept, with its name, scopes and when it was last used. A request carrying `Authorization: Bearer
// <token>` is let in ONLY by a route that declares a scope with `scoped('scenes:read')`, mounted
// before the app's session routes: everywhere else (requireAuth) a token counts for nothing, so a new
// route is closed to tokens until it says otherwise. A token can't make or revoke tokens. Each token
// is rate-limited; one that fails to read is limited per address. Answers to a token carry
// `Access-Control-Allow-Origin: *` (no cookie is ever involved), so a page elsewhere can call them.
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { Router, type Request, type RequestHandler, type Response } from 'express';
import { app, msg } from '../config.ts';
import { db } from '../db.ts';
import { fail, isFailure } from '../fail.ts';
import { rateLimit, type Limiter } from '../http/rate-limit.ts';
import type { User } from './users.ts';

/** Something a token may do, as the app declares it: the id routes check, the words people read. */
export interface TokenScope {
    /** 'scenes:read', 'log:write'… */
    id: string;
    /** "Read your scenes" */
    label: string;
    /** One short line under it */
    hint?: string;
}

export interface TokenOptions {
    scopes: TokenScope[];
    /** Tokens per account (default 20) */
    max?: number;
    /** Requests per token (default 60 a minute) */
    rate?: { max: number; windowMs: number };
}

/** The token that let this request in (set by scoped()). */
export interface ApiToken {
    id: string;
    scopes: string[];
}

declare module 'express-serve-static-core' {
    interface Request {
        apiToken?: ApiToken;
    }
}

let options: TokenOptions | null = null;
let perToken: Limiter = rateLimit({ max: 60, windowMs: 60_000 });
// A wrong token from one address: 20 in 10 minutes (a token has 256 random bits; this keeps the
// database and the logs quiet when something keeps sending an old one)
const perAddress = rateLimit({ max: 20, windowMs: 10 * 60_000 });
let resolveUser: (sub: string) => User | null = () => null;

/** Called by createServer() when the app passes `tokens`; `user` finds the account behind a token. */
export function configureTokens(opts: TokenOptions, user: (sub: string) => User | null) {
    for (const s of opts.scopes)
        if (!/^[a-z][a-z0-9:._-]{1,40}$/.test(s.id))
            throw new Error(`Token scope "${s.id}": lowercase, like scenes:read.`);
    options = opts;
    resolveUser = user;
    perToken = rateLimit({ ...(opts.rate ?? { max: 60, windowMs: 60_000 }), code: 'token_rate' });
    perToken.reset();
    perAddress.reset();
}

export const tokensEnabled = () => options !== null;

let ready = false;
function tables() {
    if (ready) return;
    ready = true;
    db.exec(`
CREATE TABLE IF NOT EXISTS api_tokens (
  id TEXT PRIMARY KEY,
  user_sub TEXT NOT NULL,
  name TEXT NOT NULL,
  scopes TEXT NOT NULL,
  hash TEXT NOT NULL UNIQUE,
  hint TEXT NOT NULL,
  created INTEGER NOT NULL,
  last_used INTEGER
);
CREATE INDEX IF NOT EXISTS api_tokens_user ON api_tokens (user_sub);
`);
}

const sha256 = (t: string) => createHash('sha256').update(t).digest('hex');

/** The bearer token of a request, or null. */
export function bearer(req: Request): string | null {
    const h = req.headers.authorization ?? '';
    const m = /^Bearer\s+(\S+)\s*$/i.exec(h);
    return m ? m[1]! : null;
}

function cors(res: Response) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Vary', 'Origin');
}

/**
 * Before the app's routes: a page elsewhere (Beacon's) asks first whether it may send a token
 * (CORS preflight). Only requests that say they will send `Authorization` are answered; no cookie
 * is ever allowed (no Allow-Credentials).
 */
export const tokenPreflight: RequestHandler = (req, res, next) => {
    if (
        req.method === 'OPTIONS' &&
        req.path.startsWith('/api/') &&
        /\bauthorization\b/i.test(String(req.headers['access-control-request-headers'] ?? ''))
    ) {
        cors(res);
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE');
        res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
        res.setHeader('Access-Control-Max-Age', '600');
        res.status(204).end();
        return;
    }
    next();
};

/** Reads a request's token: the account and the token, or a Failure (401, 403, 429). */
function verify(req: Request, token: string, scope: string): { user: User; token: ApiToken } {
    tables();
    const row = db
        .prepare('SELECT id, user_sub, scopes, last_used FROM api_tokens WHERE hash = ?')
        .get(sha256(token)) as { id: string; user_sub: string; scopes: string; last_used: number | null } | undefined;
    if (!row) {
        perAddress.hit(`ip:${req.ip ?? ''}`);
        throw fail(401, msg('token.invalid'), 'token_invalid');
    }
    const user = resolveUser(row.user_sub);
    if (!user || user.guest) throw fail(401, msg('token.invalid'), 'token_invalid');
    const scopes = row.scopes.split(' ').filter(Boolean);
    if (!scopes.includes(scope)) throw fail(403, msg('token.scope'), 'token_scope');
    perToken.hit(row.id);
    // Written at most once a minute: a busy token doesn't write on every request
    const now = Date.now();
    if (!row.last_used || now - row.last_used > 60_000)
        db.prepare('UPDATE api_tokens SET last_used = ? WHERE id = ?').run(now, row.id);
    return { user, token: { id: row.id, scopes } };
}

/**
 * A route open to tokens with this scope (and, without a token, to the signed-in account as usual).
 * Mount it before the app's `requireAuth` routes for the same path:
 *   app.get('/api/scenes', scoped('scenes:read'), listScenes);
 *   app.use('/api/scenes', requireAuth, scenes);
 */
export function scoped(scope: string, session?: RequestHandler): RequestHandler {
    return (req, res, next) => {
        const token = bearer(req);
        if (!token || !options) return (session ?? sessionFallback)(req, res, next);
        if (!options.scopes.some((s) => s.id === scope)) throw new Error(`Token scope "${scope}" is not declared.`);
        cors(res);
        try {
            const v = verify(req, token, scope);
            req.user = v.user;
            req.apiToken = v.token;
            next();
        } catch (e) {
            if (!isFailure(e)) throw e;
            res.status(e.status).json({ detail: e.message, code: e.code });
        }
    };
}

// Without a token: the usual session check (set by createServer, so this file needn't import it)
let sessionFallback: RequestHandler = (_req, res) => {
    res.status(401).json({ detail: msg('auth.required') });
};
export function setTokenSession(h: RequestHandler) {
    sessionFallback = h;
}

interface TokenRow {
    id: string;
    name: string;
    scopes: string;
    hint: string;
    created: number;
    last_used: number | null;
}
const shape = (r: TokenRow) => ({
    id: r.id,
    name: r.name,
    scopes: r.scopes.split(' ').filter(Boolean),
    hint: r.hint,
    created: r.created,
    lastUsed: r.last_used,
});

/** /api/tokens, behind requireAuth (a session: a token never reaches it). */
export function tokensRouter(): Router {
    const r = Router();
    const own = (req: Request) => {
        if (req.apiToken || !req.user) throw fail(403, msg('token.notHere'), 'token_not_here');
        if (req.user.guest) throw fail(403, msg('auth.membersOnly'));
        return req.user.sub;
    };

    r.get('/', (req: Request, res: Response) => {
        const sub = own(req);
        tables();
        const rows = db
            .prepare(
                'SELECT id, name, scopes, hint, created, last_used FROM api_tokens WHERE user_sub = ? ORDER BY created DESC'
            )
            .all(sub) as unknown as TokenRow[];
        res.json({ scopes: options?.scopes ?? [], tokens: rows.map(shape) });
    });

    r.post('/', (req: Request, res: Response) => {
        const sub = own(req);
        tables();
        const body = (req.body ?? {}) as { name?: unknown; scopes?: unknown };
        const name = typeof body.name === 'string' ? body.name.trim().replace(/\s+/g, ' ').slice(0, 60) : '';
        if (!name) throw fail(400, msg('token.name'), 'token_name');
        const known = new Set((options?.scopes ?? []).map((s) => s.id));
        const scopes = Array.isArray(body.scopes)
            ? [...new Set(body.scopes.filter((s): s is string => typeof s === 'string'))]
            : [];
        if (!scopes.length || scopes.some((s) => !known.has(s))) throw fail(400, msg('token.scopes'), 'token_scopes');
        const count = (db.prepare('SELECT COUNT(*) AS n FROM api_tokens WHERE user_sub = ?').get(sub) as { n: number })
            .n;
        if (count >= (options?.max ?? 20)) throw fail(400, msg('token.tooMany'), 'token_max');
        const secret = randomBytes(32).toString('base64url');
        const token = `${app().appId}_${secret}`;
        const row: TokenRow = {
            id: randomUUID(),
            name,
            scopes: scopes.join(' '),
            hint: `${app().appId}_${secret.slice(0, 4)}`,
            created: Date.now(),
            last_used: null,
        };
        db.prepare(
            'INSERT INTO api_tokens (id, user_sub, name, scopes, hash, hint, created) VALUES (?, ?, ?, ?, ?, ?, ?)'
        ).run(row.id, sub, row.name, row.scopes, sha256(token), row.hint, row.created);
        // The only time the token itself leaves the server
        res.setHeader('Cache-Control', 'no-store');
        res.json({ token, item: shape(row) });
    });

    r.delete('/:id', (req: Request, res: Response) => {
        const sub = own(req);
        tables();
        const done = db.prepare('DELETE FROM api_tokens WHERE id = ? AND user_sub = ?').run(String(req.params.id), sub);
        if (!done.changes) throw fail(404, msg('http.notFound'));
        res.json({ ok: true });
    });

    return r;
}

/** Revokes every token of an account (the app removing the account's data). */
export function revokeTokens(sub: string) {
    tables();
    db.prepare('DELETE FROM api_tokens WHERE user_sub = ?').run(sub);
}

/** For a route's own check: this request came with a token (not a session). */
export const viaToken = (req: Request) => Boolean(req.apiToken);
