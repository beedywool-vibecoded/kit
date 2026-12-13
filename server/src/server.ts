// The app's server: security headers, /healthz, sign-in (/auth/*, /api/session, /api/logout,
// /api/admin), the features the app passes (/api/push, /api/storage), the app's own routes, the
// PWA (web/dist) and the error handler, in that order. The app's src/index.ts is then a list of its
// routes and options: it never edits this file (docs: "What an app keeps").
import express, { type Express, type RequestHandler, type Router } from 'express';
import type { Server } from 'node:http';
import { join } from 'node:path';
import { app as appConfig } from './config.ts';
import { purgeExpired } from './db.ts';
import { devWarnings } from './dev.ts';
import { apiNotFound, errorHandler } from './http/errors.ts';
import { sameOriginWrites } from './http/origin.ts';
import { securityHeaders, type CspExtras, type Permissions } from './http/headers.ts';
import { serveStatic } from './http/static.ts';
import { adminRouter, type AdminOptions } from './auth/admin.ts';
import {
    configureAuth,
    devAs,
    exchangeCode,
    logout,
    noAuth,
    requireAuth,
    sessionInfo,
    ssoCallback,
    ssoLogin,
    tokenUser,
    type AuthOptions,
} from './auth/session.ts';
import { configureTokens, setTokenSession, tokenPreflight, tokensRouter, type TokenOptions } from './auth/tokens.ts';

export interface ServerOptions {
    /** Browser features the app uses, shared with the Launcher's frame (http/headers.ts). */
    permissions?: Permissions;
    /** Sources the app loads from elsewhere, per CSP directive. */
    csp?: CspExtras;
    /** JSON body limit (default 100kb). */
    jsonLimit?: string;
    /** Paths that read their own body (uploads, express.raw): the JSON parser leaves them alone. */
    ownBody?: (path: string) => boolean;
    /** Other sites whose pages may write here with the session cookie (`https://lock.example.com`);
     *  ALLOWED_ORIGINS adds to them. Every other cross-site write that carries a cookie is refused. */
    origins?: string[];
    /** Express's trust proxy (default TRUST_PROXY, else 'loopback'). */
    trustProxy?: string;
    /** BlackLight sign-in; `false`: no accounts at all (no /auth routes, no /api/session). */
    auth?: AuthOptions | false;
    admin?: AdminOptions;
    /** Personal API tokens (Settings > Account): the scopes the app's `scoped()` routes accept. Off
     *  when left out. Needs sign-in (not `auth: false`). */
    tokens?: TokenOptions;
    /** /api/push: notifyRouter() from the kit's notify module, or the app's own. */
    push?: Router;
    /** /api/storage: storageRouter() from the kit's storage module (the app may add its own after). */
    storage?: Router | Router[];
    /** Middleware for every request, right after the security headers: before sign-in (/auth, /api/session)
     *  too (Forge: the request's language, so sign-in pages and messages are in it). */
    early?: RequestHandler[];
    /** Middleware for every /api request, before the routes (activity, language, schedules…). */
    before?: RequestHandler[];
    /** The app's routes; `requireAuth` is passed for convenience. Mounted before the /api 404. */
    routes: (app: Express, requireAuth: RequestHandler) => void;
    /** Extra fields of /healthz (a revision…). */
    health?: () => Record<string, unknown>;
    /** The built PWA (default STATIC_DIR, else web/dist next to server/). */
    staticDir?: string;
    /** Gzip the build's JS, CSS and SVG (no proxy in front that does it). */
    compress?: boolean;
    /** Started once the server listens (schedulers, a WebSocket upgrade…). */
    onListen?: (server: Server) => void;
    /** On SIGTERM/SIGINT, before the process ends (close streams…); given 3 s at most. */
    onShutdown?: () => Promise<void> | void;
}

export function createServer(opts: ServerOptions) {
    const cfg = appConfig();
    const app = express();
    app.disable('x-powered-by');
    app.set('trust proxy', opts.trustProxy ?? process.env.TRUST_PROXY ?? 'loopback');

    const json = express.json({ limit: opts.jsonLimit ?? '100kb' });
    const own = opts.ownBody;
    app.use(own ? (req, res, next) => (own(req.path) ? next() : json(req, res, next)) : json);
    app.use(securityHeaders({ permissions: opts.permissions, csp: opts.csp }));
    // Before every route, sign-in's own included (POST /api/logout)
    app.use(sameOriginWrites({ origins: opts.origins }));
    for (const mw of opts.early ?? []) app.use(mw);
    if (opts.tokens && opts.auth !== false) app.use(tokenPreflight);

    app.get('/healthz', (_req, res) => {
        res.json({ status: 'ok', ...(opts.health?.() ?? {}) });
    });

    if (opts.auth !== false) {
        configureAuth(opts.auth ?? {});
        app.get('/api/session', sessionInfo);
        app.get('/auth/login', ssoLogin);
        app.get('/auth/callback', ssoCallback);
        app.post('/auth/exchange', exchangeCode);
        app.get('/auth/dev/as', devAs);
        app.post('/api/logout', logout);
    }
    for (const mw of opts.before ?? []) app.use('/api', mw);
    // After the app's own checks: an app closing its API for a while (Stash's schedule) closes this too
    if (opts.auth !== false) app.use('/api/admin', requireAuth, adminRouter(opts.admin));
    if (opts.tokens && opts.auth !== false) {
        configureTokens(opts.tokens, tokenUser);
        setTokenSession(requireAuth);
        app.use('/api/tokens', requireAuth, tokensRouter());
    }
    if (opts.push) app.use('/api/push', requireAuth, opts.push);
    if (opts.storage) app.use('/api/storage', requireAuth, ...[opts.storage].flat());
    opts.routes(app, requireAuth);
    app.use('/api', apiNotFound);

    serveStatic(app, opts.staticDir ?? process.env.STATIC_DIR ?? join(process.cwd(), '../web/dist'), {
        compress: opts.compress,
    });
    app.use(errorHandler);

    /** Listens on PORT/HOST (tests mount `app` themselves with NO_LISTEN=1). */
    function listen() {
        if (process.env.NO_LISTEN === '1') return null;
        devWarnings();
        if (opts.auth !== false) setInterval(purgeExpired, 3600 * 1000).unref();
        const port = Number(process.env.PORT ?? cfg.port);
        const host = process.env.HOST ?? '0.0.0.0';
        const server = app.listen(port, host, () =>
            console.log(`${cfg.appId} on http://${host}:${port}${noAuth() ? ' (AUTH=none: no sign-in)' : ''}`)
        );
        opts.onListen?.(server);
        if (opts.onShutdown) {
            const stop = opts.onShutdown;
            for (const sig of ['SIGTERM', 'SIGINT'] as const)
                process.once(sig, () => {
                    const done = () => process.exit(0);
                    setTimeout(done, 3000).unref();
                    void Promise.resolve()
                        .then(stop)
                        .catch((e: unknown) => console.error('shutdown', e))
                        .finally(done);
                });
        }
        return server;
    }

    return { app, listen };
}
