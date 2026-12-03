// A stand-in for Google in tests (GOOGLE_ACCOUNTS_URL / GOOGLE_OAUTH2_URL / GOOGLE_API_URL): the
// consent page (redirects straight back with a code), /token for the code and for a refresh token,
// /revoke, and Drive as the kit uses it: about, folders by name under a parent, the files of a folder,
// resumable uploads (new files, and updates in place that may move a file), downloads and deletes.
// Nothing here reaches Google.
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import { randomBytes } from 'node:crypto';
import type { AddressInfo } from 'node:net';

export const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const FOLDER = 'application/vnd.google-apps.folder';

interface FakeFile {
    id: string;
    name: string;
    mimeType: string;
    parents: string[];
    trashed: boolean;
    modified: number;
    data: Buffer;
}

export async function fakeGoogle(clientId = 'test-client', clientSecret = 'test-secret') {
    const codes = new Map<string, { redirect: string }>();
    const refresh = new Set<string>();
    const accesses = new Set<string>();
    const revoked: string[] = [];
    const files = new Map<string, FakeFile>();
    const sessions = new Map<
        string,
        {
            fileId: string | null;
            name: string;
            parents: string[];
            add: string | null;
            remove: string | null;
            type: string;
            total: number;
            /** pieces taken so far (an upload sent in several ranged PUTs, as the media pipeline does) */
            parts: Buffer[];
            got: number;
        }
    >();
    /** Each file Drive took: its name, and whether it updated an existing file */
    const puts: { name: string; update: boolean }[] = [];
    /**
     * The next uploads to answer 503 (a Drive having a bad moment); `start`: the next uploads refused
     * when they open, as a full Drive does (403 storageQuotaExceeded)
     */
    const failNext = { put: 0, start: 0 };
    /** every byte Drive was sent */
    const received: Buffer[] = [];
    let n = 0;
    let base = '';
    let account = { emailAddress: 'me@gmail.example', displayName: 'Me' };

    const server: Server = createServer(async (req, res) => {
        const url = new URL(req.url ?? '/', base);
        const json = (status: number, o: unknown) => {
            res.statusCode = status;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify(o));
        };
        if (url.pathname === '/o/oauth2/v2/auth') {
            const q = url.searchParams;
            if (q.get('client_id') !== clientId) return json(400, { error: 'invalid_client' });
            const code = randomBytes(8).toString('hex');
            codes.set(code, { redirect: q.get('redirect_uri') ?? '' });
            const back = new URL(q.get('redirect_uri') ?? '');
            back.searchParams.set('state', q.get('state') ?? '');
            back.searchParams.set('code', code);
            res.statusCode = 302;
            res.setHeader('Location', String(back));
            return res.end();
        }
        if (url.pathname === '/token' && req.method === 'POST') {
            let body = '';
            for await (const c of req) body += c;
            const f = new URLSearchParams(body);
            if (f.get('client_id') !== clientId || f.get('client_secret') !== clientSecret)
                return json(401, { error: 'invalid_client' });
            if (f.get('grant_type') === 'refresh_token') {
                const token = f.get('refresh_token') ?? '';
                // Revoked, or never handed out: Google's own answer for a withdrawn consent
                if (!refresh.has(token) || revoked.includes(token)) return json(400, { error: 'invalid_grant' });
                const access = randomBytes(8).toString('hex');
                accesses.add(access);
                return json(200, { access_token: access, expires_in: 3600, scope: SCOPE, token_type: 'Bearer' });
            }
            const entry = codes.get(f.get('code') ?? '');
            codes.delete(f.get('code') ?? '');
            if (!entry || entry.redirect !== f.get('redirect_uri')) return json(400, { error: 'invalid_grant' });
            const access = randomBytes(8).toString('hex');
            const next = randomBytes(8).toString('hex');
            accesses.add(access);
            refresh.add(next);
            return json(200, {
                access_token: access,
                refresh_token: next,
                expires_in: 3600,
                scope: SCOPE,
                token_type: 'Bearer',
            });
        }
        if (url.pathname === '/revoke' && req.method === 'POST') {
            let body = '';
            for await (const c of req) body += c;
            const token = new URLSearchParams(body).get('token') ?? '';
            revoked.push(token);
            refresh.delete(token);
            return json(200, {});
        }
        const auth = String(req.headers.authorization ?? '').replace(/^Bearer /, '');
        const readBody = async () => {
            const parts: Buffer[] = [];
            for await (const c of req) parts.push(c as Buffer);
            return Buffer.concat(parts);
        };
        if (url.pathname.startsWith('/drive/') || url.pathname.startsWith('/upload/')) {
            if (!accesses.has(auth)) return json(401, { error: 'invalid_token' });
        }
        if (url.pathname === '/drive/v3/about') {
            const usage = [...files.values()].reduce((s, f) => s + f.data.length, 0);
            return json(200, { user: account, storageQuota: { limit: String(15 * 1024 ** 3), usage: String(usage) } });
        }
        // Queries the app makes: a folder by name (under a parent), the files of a folder
        if (url.pathname === '/drive/v3/files' && req.method === 'GET') {
            const q = url.searchParams.get('q') ?? '';
            const str = (re: RegExp) => {
                const m = re.exec(q)?.[1];
                return m === undefined ? undefined : m.replace(/\\(.)/g, '$1');
            };
            const name = str(/name = '((?:[^'\\]|\\.)*)'/);
            const parent = str(/'((?:[^'\\]|\\.)*)' in parents/);
            const list = [...files.values()].filter(
                (f) =>
                    !f.trashed &&
                    (name === undefined || f.name === name) &&
                    (parent === undefined || f.parents.includes(parent)) &&
                    (!q.includes(`mimeType = '${FOLDER}'`) || f.mimeType === FOLDER) &&
                    (!q.includes(`mimeType != '${FOLDER}'`) || f.mimeType !== FOLDER)
            );
            list.sort((a, b) => b.modified - a.modified);
            return json(200, {
                files: list.map((f) => ({
                    id: f.id,
                    name: f.name,
                    size: String(f.data.length),
                    modifiedTime: new Date(f.modified).toISOString(),
                })),
            });
        }
        if (url.pathname === '/drive/v3/files' && req.method === 'POST') {
            const meta = JSON.parse((await readBody()).toString()) as {
                name: string;
                mimeType: string;
                parents?: string[];
            };
            const id = `folder-${++n}`;
            files.set(id, {
                id,
                name: meta.name,
                mimeType: meta.mimeType,
                parents: meta.parents ?? [],
                trashed: false,
                modified: Date.now(),
                data: Buffer.alloc(0),
            });
            return json(200, { id });
        }
        // A new file, or an existing one updated (PATCH /upload/drive/v3/files/<id>)
        const up = /^\/upload\/drive\/v3\/files(?:\/([^/]+))?$/.exec(url.pathname);
        if (
            up &&
            (req.method === 'POST' || req.method === 'PATCH') &&
            url.searchParams.get('uploadType') === 'resumable'
        ) {
            const meta = JSON.parse((await readBody()).toString() || '{}') as {
                name?: string;
                parents?: string[];
                mimeType?: string;
            };
            const target = up[1] ? files.get(decodeURIComponent(up[1])) : undefined;
            if (up[1] && !target) return json(404, {});
            if (failNext.start) {
                failNext.start--;
                return json(403, { error: { code: 403, errors: [{ reason: 'storageQuotaExceeded' }] } });
            }
            const sid = `s${++n}`;
            sessions.set(sid, {
                fileId: target?.id ?? null,
                name: meta.name ?? target?.name ?? '',
                parents: meta.parents ?? [],
                add: url.searchParams.get('addParents'),
                remove: url.searchParams.get('removeParents'),
                type: String(req.headers['x-upload-content-type'] ?? meta.mimeType ?? 'application/octet-stream'),
                total: Number(req.headers['x-upload-content-length']),
                parts: [],
                got: 0,
            });
            res.statusCode = 200;
            res.setHeader('location', `${base}/upload/drive/v3/files?uploadType=resumable&upload_id=${sid}`);
            return res.end();
        }
        if (url.pathname === '/upload/drive/v3/files' && req.method === 'PUT') {
            const sid = url.searchParams.get('upload_id') ?? '';
            const s = sessions.get(sid);
            if (!s) return json(404, {});
            if (failNext.put) {
                failNext.put--;
                return json(503, {});
            }
            let data = await readBody();
            // A piece of a resumable upload ("bytes 0-262143/1000000"): in order, whole 256 KiB units
            // but the last; Drive answers 308 until it has everything
            const range = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(String(req.headers['content-range'] ?? ''));
            if (range) {
                const start = Number(range[1]);
                assert.equal(Number(range[3]), s.total);
                assert.equal(start, s.got, 'pieces arrive in order');
                assert.equal(Number(range[2]) - start + 1, data.length);
                if (start + data.length < s.total) assert.equal(data.length % (256 * 1024), 0, 'whole 256 KiB units');
                received.push(data);
                s.parts.push(data);
                s.got += data.length;
                if (s.got < s.total) {
                    res.statusCode = 308;
                    res.setHeader('range', `bytes=0-${s.got - 1}`);
                    return res.end();
                }
                data = Buffer.concat(s.parts);
            } else if (data.length !== s.total) return json(400, {});
            else received.push(data);
            sessions.delete(sid);
            puts.push({ name: s.name, update: Boolean(s.fileId) });
            if (s.fileId) {
                const f = files.get(s.fileId)!;
                f.name = s.name;
                f.data = data;
                f.mimeType = s.type;
                f.modified = Date.now();
                if (s.add) f.parents = [...f.parents.filter((p) => !s.remove?.split(',').includes(p)), s.add];
                return json(200, { id: f.id });
            }
            const id = `file-${++n}`;
            files.set(id, {
                id,
                name: s.name,
                mimeType: s.type,
                parents: s.parents,
                trashed: false,
                modified: Date.now(),
                data,
            });
            return json(200, { id });
        }
        const fm = /^\/drive\/v3\/files\/([^/]+)$/.exec(url.pathname);
        if (fm) {
            const f = files.get(decodeURIComponent(fm[1]!));
            if (!f) return json(404, {});
            if (req.method === 'DELETE') {
                files.delete(f.id);
                // Like Drive: a folder's files go with it
                for (const c of [...files.values()]) if (c.parents.includes(f.id)) files.delete(c.id);
                res.statusCode = 204;
                return res.end();
            }
            if (req.method === 'PATCH') {
                const meta = JSON.parse((await readBody()).toString() || '{}') as { name?: string };
                if (meta.name) f.name = meta.name;
                const add = url.searchParams.get('addParents');
                const remove = url.searchParams.get('removeParents')?.split(',') ?? [];
                if (add) f.parents = [...f.parents.filter((p) => !remove.includes(p)), add];
                return json(200, { id: f.id });
            }
            if (url.searchParams.get('alt') === 'media') {
                // A byte range of the file (the media pipeline reads chunks), or all of it
                const want = /^bytes=(\d+)-(\d+)$/.exec(String(req.headers.range ?? ''));
                if (!want) return res.end(f.data);
                const a = Number(want[1]);
                const b = Math.min(Number(want[2]), f.data.length - 1);
                res.statusCode = 206;
                res.setHeader('content-range', `bytes ${a}-${b}/${f.data.length}`);
                return res.end(f.data.subarray(a, b + 1));
            }
            return json(200, { id: f.id, name: f.name, parents: f.parents, trashed: f.trashed });
        }
        json(404, {});
    });
    const pathOfFolder = (f: FakeFile): string => {
        const parent = f.parents[0] ? files.get(f.parents[0]) : undefined;
        return parent ? `${pathOfFolder(parent)}/${f.name}` : f.name;
    };
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    return {
        env: {
            GOOGLE_CLIENT_ID: clientId,
            GOOGLE_CLIENT_SECRET: clientSecret,
            GOOGLE_ACCOUNTS_URL: base,
            GOOGLE_OAUTH2_URL: base,
            GOOGLE_API_URL: base,
        },
        revoked,
        files,
        puts,
        failNext,
        /** The path of a file by names: "Template/My song/My song.mid" */
        pathOf: (f: FakeFile): string => {
            const parent = f.parents[0] ? files.get(f.parents[0]) : undefined;
            return parent ? `${pathOfFolder(parent)}/${f.name}` : f.name;
        },
        received,
        /** Another account connected next time: what the address shown in Settings comes from. */
        setAccount: (a: { emailAddress: string; displayName: string }) => (account = a),
        close: () => server.close(),
    };
}
