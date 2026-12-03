// Serves the built PWA (web/dist): hashed build files cached forever, everything else checked every
// time, and index.html for every route of the PWA. `compress`: the build's JS, CSS and SVG are sent
// gzipped (made once, kept in memory), for servers with no proxy in front that compresses.
import express, { type Express } from 'express';
import { existsSync, readFileSync } from 'node:fs';
import { extname, resolve, sep } from 'node:path';
import { gzipSync } from 'node:zlib';

export interface StaticOptions {
    compress?: boolean;
}

export function serveStatic(app: Express, dir: string, opts: StaticOptions = {}) {
    const root = resolve(dir);
    if (!existsSync(root)) return false;
    if (opts.compress) {
        const packed = new Map<string, Buffer>();
        app.get(/^\/assets\/[\w.-]+\.(?:js|css|svg)$/, (req, res, next) => {
            if (!/\bgzip\b/.test(String(req.headers['accept-encoding'] ?? ''))) return next();
            const file = resolve(root, `.${req.path}`);
            if (!file.startsWith(root + sep)) return next();
            let gz = packed.get(file);
            if (!gz) {
                if (!existsSync(file)) return next();
                gz = gzipSync(readFileSync(file), { level: 9 });
                packed.set(file, gz);
            }
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
            res.setHeader('Content-Encoding', 'gzip');
            res.setHeader('Vary', 'Accept-Encoding');
            res.type(extname(file)).send(gz);
        });
    }
    app.use(
        express.static(root, {
            index: false,
            setHeaders(res, path) {
                // Build files have hashed names: cached forever; everything else is checked every time
                res.setHeader(
                    'Cache-Control',
                    path.includes(`${sep}assets${sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache'
                );
                if (path.endsWith('sw.js')) res.setHeader('Service-Worker-Allowed', '/');
                // The app's icons, readable from the Launcher: it keeps a copy to show away from this
                // app's network, and only replaces it with an icon it can check (launcher sw.js)
                if (/[\\/](icons[\\/][^\\/]+|favicon\.svg)$/.test(path))
                    res.setHeader('Access-Control-Allow-Origin', '*');
            },
        })
    );
    // The PWA's routes: index.html. `root`: a checkout under a dot folder (.claude/worktrees) would
    // otherwise count as a hidden file and be refused
    app.get(/^(?!\/api\/).*/, (_req, res) => {
        res.setHeader('Cache-Control', 'no-cache');
        res.sendFile('index.html', { root });
    });
    return true;
}
