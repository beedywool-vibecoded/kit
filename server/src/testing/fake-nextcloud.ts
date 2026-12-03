// A stand-in for a Nextcloud server in tests: Login Flow v2 (the flow, its poll, a grant the test
// gives in place of the person), the current user (OCS), app password deletion, and a tiny WebDAV
// (MKCOL, PUT, GET with Range, DELETE of files and folders, PROPFIND depth 1) checked against the app
// password. `full` answers 507 to uploads. Nothing here reaches a real Nextcloud.
import { createServer, type Server } from 'node:http';
import { randomBytes } from 'node:crypto';
import type { AddressInfo } from 'node:net';

export async function fakeNextcloud(
    user: { id: string; displayname: string; email: string; quota?: Record<string, number> } = {
        id: 'ana',
        displayname: 'Ana Cloud',
        email: 'ana@cloud.example',
        // 1 GB used of a 5 GB quota (Nextcloud's shape: quota > 0 when the admin set one)
        quota: { used: 1_073_741_824, total: 5_368_709_120, quota: 5_368_709_120, free: 4_294_967_296 },
    }
) {
    const flows = new Map<string, { granted: boolean; password: string }>();
    const passwords = new Set<string>();
    const revoked: string[] = [];
    const folders = new Set<string>();
    const files = new Map<string, Buffer>();
    const state = { full: false, received: [] as Buffer[] };
    let base = '';

    const authed = (h: string | undefined) => {
        const [login, pass] = Buffer.from((h ?? '').replace(/^Basic /, ''), 'base64')
            .toString()
            .split(':');
        return login === user.id && passwords.has(pass ?? '');
    };

    const server: Server = createServer(async (req, res) => {
        const url = new URL(req.url ?? '/', base);
        const p = decodeURIComponent(url.pathname);
        const json = (status: number, o: unknown) => {
            res.statusCode = status;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify(o));
        };
        let body = Buffer.alloc(0);
        for await (const c of req) body = Buffer.concat([body, c as Buffer]);

        if (p === '/index.php/login/v2' && req.method === 'POST') {
            const token = randomBytes(16).toString('hex');
            flows.set(token, { granted: false, password: '' });
            return json(200, {
                poll: { token, endpoint: `${base}/login/v2/poll` },
                login: `${base}/login/v2/flow/${token}`,
            });
        }
        if (p === '/index.php/login/v2/poll' && req.method === 'POST') {
            const f = flows.get(new URLSearchParams(body.toString()).get('token') ?? '');
            if (!f?.granted) return json(404, []);
            flows.clear();
            return json(200, { server: base, loginName: user.id, appPassword: f.password });
        }
        if (p.startsWith('/ocs/')) {
            if (req.headers['ocs-apirequest'] !== 'true') return json(400, {});
            if (!authed(req.headers.authorization)) return json(401, {});
            if (p === '/ocs/v2.php/cloud/user') return json(200, { ocs: { data: user } });
            if (p === '/ocs/v2.php/core/apppassword' && req.method === 'DELETE') {
                const pass = Buffer.from(req.headers.authorization!.slice(6), 'base64').toString().split(':')[1]!;
                passwords.delete(pass);
                revoked.push(pass);
                return json(200, { ocs: { data: [] } });
            }
            return json(404, {});
        }
        const dav = `/remote.php/dav/files/${user.id}/`;
        if (p.startsWith(dav)) {
            if (!authed(req.headers.authorization)) return json(401, {});
            const key = p.slice(dav.length);
            const hasParent = (k: string) => {
                const parent = k.replace(/[^/]+\/?$/, '');
                return !parent || folders.has(parent);
            };
            res.statusCode = 200;
            switch (req.method) {
                case 'MKCOL':
                    if (!hasParent(key)) return json(409, {});
                    res.statusCode = folders.has(key) ? 405 : 201;
                    folders.add(key);
                    return res.end();
                case 'PUT':
                    if (state.full) return json(507, {});
                    // Like Nextcloud: no folder is made on the way
                    if (!hasParent(key)) return json(404, {});
                    res.statusCode = files.has(key) ? 204 : 201;
                    files.set(key, body);
                    state.received.push(body);
                    return res.end();
                case 'PROPFIND': {
                    // Depth 1: the folder, then what's directly in it
                    const dir = key.endsWith('/') || !key ? key : `${key}/`;
                    if (dir && !folders.has(dir)) return json(404, {});
                    const href = (k: string) => `${dav}${k.split('/').map(encodeURIComponent).join('/')}`;
                    const entry = (k: string, size: number | null) =>
                        `<d:response><d:href>${href(k)}</d:href><d:propstat><d:prop>` +
                        (size === null
                            ? '<d:resourcetype><d:collection/></d:resourcetype>'
                            : `<d:resourcetype/><d:getcontentlength>${size}</d:getcontentlength>`) +
                        `<d:getlastmodified>${new Date().toUTCString()}</d:getlastmodified>` +
                        '</d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>';
                    const inside = (k: string) =>
                        k.startsWith(dir) && k !== dir && !k.slice(dir.length).replace(/\/$/, '').includes('/');
                    const out = [entry(dir, null)];
                    for (const f of folders) if (inside(f)) out.push(entry(f, null));
                    for (const [k, v] of files) if (inside(k)) out.push(entry(k, v.length));
                    res.statusCode = 207;
                    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
                    return res.end(
                        `<?xml version="1.0"?><d:multistatus xmlns:d="DAV:">${out.join('')}</d:multistatus>`
                    );
                }
                case 'GET': {
                    const f = files.get(key);
                    if (!f) return json(404, {});
                    const m = /^bytes=(\d+)-(\d*)$/.exec(String(req.headers.range ?? ''));
                    if (!m) return res.end(f);
                    const end = m[2] ? Number(m[2]) : f.length - 1;
                    res.statusCode = 206;
                    res.setHeader('Content-Range', `bytes ${m[1]}-${end}/${f.length}`);
                    return res.end(f.subarray(Number(m[1]), end + 1));
                }
                case 'MOVE': {
                    const f = files.get(key);
                    const d = req.headers.destination;
                    if (!f || typeof d !== 'string') return json(404, {});
                    const to = decodeURIComponent(new URL(d).pathname).slice(dav.length);
                    if (!hasParent(to)) return json(409, {});
                    files.delete(key);
                    files.set(to, f);
                    res.statusCode = 201;
                    return res.end();
                }
                case 'DELETE':
                    if (key.endsWith('/')) {
                        // A folder goes with everything in it
                        if (!folders.has(key)) return json(404, {});
                        for (const f of [...folders]) if (f.startsWith(key)) folders.delete(f);
                        for (const k of [...files.keys()]) if (k.startsWith(key)) files.delete(k);
                        res.statusCode = 204;
                        return res.end();
                    }
                    res.statusCode = files.delete(key) ? 204 : 404;
                    return res.end();
            }
        }
        json(404, {});
    });
    server.listen(0, '127.0.0.1');
    await new Promise((r) => server.once('listening', r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

    return {
        base,
        folders,
        files,
        revoked,
        state,
        /** The person signs in and grants access on Nextcloud's page: every open flow gets a password. */
        grant() {
            for (const f of flows.values()) {
                f.granted = true;
                f.password = randomBytes(12).toString('hex');
                passwords.add(f.password);
            }
        },
        /** The person removes the app's device from their Nextcloud. */
        revokeAll() {
            passwords.clear();
        },
        close: () => server.close(),
    };
}
