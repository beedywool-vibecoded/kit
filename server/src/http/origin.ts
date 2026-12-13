// Cross-site writes: refused when they carry a cookie. The session cookie is SameSite=Lax opened
// directly, but SameSite=None inside the Launcher's frame, so any site could otherwise make the
// browser send it with a form or a fetch (a POST that disconnects a storage, runs a mirror…).
// A write sent without cookies (a personal API token, a device, a server) has no session to borrow
// and passes; so do reads, which never change anything.
import type { Request, RequestHandler } from 'express';
import { msg } from '../config.ts';
import { fail } from '../fail.ts';

export interface OriginOptions {
    /** Other origins whose pages may write with the cookie (`https://lock.example.com`); ALLOWED_ORIGINS
     *  (comma-separated) adds to them. */
    origins?: string[];
}

const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);

/** The origin the browser addressed: the Host header, or X-Forwarded-Host behind a trusted proxy. */
function ownHost(req: Request): string {
    const fwd = req.app.get('trust proxy fn')?.(req.socket.remoteAddress ?? '', 0)
        ? req.get('x-forwarded-host')?.split(',')[0]?.trim()
        : undefined;
    return (fwd || req.get('host') || '').toLowerCase();
}

export function sameOriginWrites(opts: OriginOptions = {}): RequestHandler {
    const extra = () =>
        new Set(
            [...(opts.origins ?? []), ...(process.env.ALLOWED_ORIGINS ?? '').split(',')]
                .map((o) => o.trim().replace(/\/+$/, '').toLowerCase())
                .filter(Boolean)
        );
    return (req, _res, next) => {
        if (SAFE.has(req.method) || !req.headers.cookie) return next();
        const origin = req.get('origin')?.toLowerCase();
        if (origin && origin !== 'null' && extra().has(origin)) return next();
        // The browser's own word first: it doesn't depend on a proxy keeping the Host header
        const site = req.get('sec-fetch-site');
        if (site === 'same-origin' || site === 'none') return next();
        if (site === 'cross-site' || site === 'same-site' || origin === 'null')
            return next(fail(403, msg('http.crossSite')));
        // An older browser: its Origin against the address it asked for
        if (origin) {
            let host = '';
            try {
                host = new URL(origin).host;
            } catch {
                /* refused below */
            }
            if (!host || host !== ownHost(req)) return next(fail(403, msg('http.crossSite')));
        }
        // Neither header: not a browser's cross-site request
        next();
    };
}
