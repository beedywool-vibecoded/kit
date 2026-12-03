// The media pipeline on the three storages the kit brings, behind fakes: Google Drive (fake-google),
// Telegram (fake-telegram) and a Nextcloud with chunked upload v2 (a small fake below: the kit's
// fake-nextcloud has no upload area). What must hold: each one takes the encrypted file in its own
// piece sizes and gives back any byte range, a big file goes to Telegram in several documents, a
// Drive failing on the first piece hands the file to the next storage, and deleting removes it there.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { startApp, USERS } from './helpers.ts';
import { fakeGoogle } from '../src/testing/fake-google.ts';
import { fakeTelegram } from '../src/testing/fake-telegram.ts';

const MiB = 1024 * 1024;

let t: Awaited<ReturnType<typeof startApp>>;
let g: Awaited<ReturnType<typeof fakeGoogle>>;
let nc: Awaited<ReturnType<typeof miniNextcloud>>;
const tg = fakeTelegram({
    '+15550001111': {
        user: { id: '1001', name: 'Ana Frames', username: 'ana_frames', phone: '+15550001111' },
        password: null,
    },
});
let admin = '';
type Media = typeof import('../src/media/index.ts');
let media: Media;
const OWNER = USERS.admin.sub;

/** A Nextcloud's WebDAV with the chunked upload area (remote.php/dav/uploads), no sign-in checks. */
async function miniNextcloud() {
    const files = new Map<string, Buffer>();
    const folders = new Set<string>();
    const uploads = new Map<string, Map<string, Buffer>>();
    const chunkSizes: number[] = [];
    let base = '';
    const server: Server = createServer(async (req, res) => {
        const p = decodeURIComponent(new URL(req.url ?? '/', base).pathname);
        const parts: Buffer[] = [];
        for await (const c of req) parts.push(c as Buffer);
        const body = Buffer.concat(parts);
        const end = (status: number, data?: Buffer) => {
            res.statusCode = status;
            res.end(data);
        };
        const dest = () =>
            decodeURIComponent(new URL(String(req.headers.destination)).pathname).replace(/^.*?\/files\/ana\//, '');
        let m = /^\/remote\.php\/dav\/uploads\/ana\/([^/]+)(?:\/(.+))?$/.exec(p);
        if (m) {
            const [, dir = '', chunk] = m;
            if (req.method === 'MKCOL' && !chunk) {
                assert.ok(Number(req.headers['oc-total-length']) > 0, 'the total is announced');
                uploads.set(dir, new Map());
                return end(201);
            }
            const up = uploads.get(dir);
            if (!up) return end(404);
            if (req.method === 'PUT' && chunk) {
                up.set(chunk, body);
                chunkSizes.push(body.length);
                return end(201);
            }
            if (req.method === 'MOVE' && chunk === '.file') {
                const names = [...up.keys()].sort();
                const sizes = names.map((n) => up.get(n)!.length);
                sizes.slice(0, -1).forEach((s) => assert.ok(s >= 5 * MiB, 'chunks of 5 MiB at least but the last'));
                files.set(dest(), Buffer.concat(names.map((n) => up.get(n)!)));
                uploads.delete(dir);
                return end(201);
            }
            return end(405);
        }
        m = /^\/remote\.php\/dav\/files\/ana\/(.*)$/.exec(p);
        if (!m) return end(404);
        const key = m[1]!;
        if (req.method === 'MKCOL') {
            const had = folders.has(key);
            folders.add(key);
            return end(had ? 405 : 201);
        }
        const f = files.get(key);
        if (req.method === 'DELETE') return end(files.delete(key) ? 204 : 404);
        if (req.method === 'GET') {
            if (!f) return end(404);
            const r = /^bytes=(\d+)-(\d+)$/.exec(String(req.headers.range ?? ''));
            if (!r) return end(200, f);
            res.setHeader('content-range', `bytes ${r[1]}-${r[2]}/${f.length}`);
            return end(206, f.subarray(Number(r[1]), Number(r[2]) + 1));
        }
        end(405);
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    return { base, files, chunkSizes, close: () => server.close() };
}

const post = (cookie: string, path: string, body: unknown = {}) =>
    t.api(cookie, path, { method: 'POST', body: JSON.stringify(body) });

const sample = (n: number, seed = 7) => {
    const b = Buffer.alloc(n);
    for (let i = 0; i < n; i++) b[i] = (i * seed + (i >> 9)) & 0xff;
    return b;
};

before(async () => {
    g = await fakeGoogle();
    nc = await miniNextcloud();
    t = await startApp({
        ...g.env,
        TELEGRAM_API_ID: '12345',
        TELEGRAM_API_HASH: 'fakehash',
        STORAGE_SECRET_KEY: 'd'.repeat(64),
        NEXTCLOUD_ALLOW_LOCAL: '1',
        NODE_ENV: 'test',
    });
    process.env.PUBLIC_URL = t.base;
    const { telegramClients } = await import('../src/storage/telegram.ts');
    telegramClients.create = tg.create;
    media = await import('../src/media/index.ts');
    admin = (await t.signIn('admin')).cookie;

    // Google Drive, through the consent popup
    const start = await t.api(admin, '/storage/drive/connect', { redirect: 'manual' });
    const decided = await fetch(new URL(start.headers.get('location')!), { redirect: 'manual' });
    await fetch(new URL(decided.headers.get('location')!), { headers: { cookie: admin }, redirect: 'manual' });
    // Telegram, with the fake's code
    await post(admin, '/storage/telegram/code', { phone: '+15550001111' });
    assert.equal((await post(admin, '/storage/telegram/signin', { code: '12345' })).status, 200);
    // Nextcloud: the connection as Login Flow v2 leaves it (nextcloud.test.ts covers the flow)
    const { nextcloudStatus } = await import('../src/storage/nextcloud.ts');
    const { sealText } = await import('../src/storage/secret.ts');
    const { db } = await import('../src/db.ts');
    nextcloudStatus(OWNER);
    db.prepare(
        `INSERT INTO storage_nextcloud (owner, server, user_id, secret, connected) VALUES (?, ?, 'ana', ?, ?)`
    ).run(OWNER, nc.base, sealText(`nextcloud:${OWNER}`, JSON.stringify({ login: 'ana', password: 'pw' })), Date.now());
});

after(() => {
    t?.close();
    g?.close();
    nc?.close();
});

/** Uploads in pieces of `piece` bytes, as the browser does. */
async function upload(data: Buffer, piece: number) {
    const opened = await media.openUpload(OWNER, data.length);
    assert.ok(opened);
    let row = {
        uid: opened.uid,
        owner: OWNER,
        size: data.length,
        wrapped: opened.wrapped,
        dest: opened.backend as string,
        received: 0,
        sent: 0,
        session: opened.session as string | null,
    };
    let ref: string | null = null;
    for (let off = 0; off < data.length; off += piece) {
        const r = await media.receivePiece(row, off, data.subarray(off, off + piece));
        row = { ...row, received: r.received, sent: r.sent, dest: r.backend, session: r.session };
        ref = r.ref ?? ref;
    }
    return { opened, file: { ...row, backend: row.dest, ref: media.checkComplete(row, ref) } };
}

async function range(f: Parameters<Media['readWhole']>[0], first: number, last: number) {
    const out: Buffer[] = [];
    for await (const c of media.plainChunks(f, first, last, AbortSignal.timeout(10_000))) out.push(c);
    return Buffer.concat(out);
}

test('every storage connected: Google Drive comes first, the others after it', () => {
    assert.deepEqual(
        media.storageOrder(OWNER).map((b) => b.id),
        ['drive', 'telegram', 'nextcloud']
    );
    assert.deepEqual(media.storageOwners(), [OWNER]);
});

test('Google Drive: a file in the app folder under a name that says nothing, read back by range', async () => {
    const data = sample(media.CHUNK * 2 + 300);
    const { file } = await upload(data, media.PIECE);
    assert.equal(file.backend, 'drive');
    const stored = g.files.get(file.ref)!;
    assert.equal(stored.name, `template-${file.uid}`);
    assert.equal(g.pathOf(stored), `Template/template-${file.uid}`);
    assert.equal(stored.data.indexOf(data.subarray(1000, 1064)), -1);
    assert.deepEqual(await media.readWhole(file), data);
    assert.deepEqual(await range(file, 1, 2), data.subarray(media.CHUNK));
    await media.removeFile(file);
    assert.equal(g.files.has(file.ref), false);
});

test('Google Drive failing on the first piece: the file goes to Telegram', async () => {
    g.failNext.put = 1;
    const data = sample(media.CHUNK + 5, 3);
    const { opened, file } = await upload(data, media.PIECE);
    assert.equal(opened.backend, 'drive');
    assert.equal(file.backend, 'telegram');
    assert.deepEqual(await media.readWhole(file), data);
    await media.removeFile(file);
});

test('Telegram: a big file in several documents, pieces of whole parts, any range read back', async () => {
    media.setFavorite(OWNER, 'telegram');
    // Documents of 4 parts (2 MiB) instead of 3984, to see a file split without sending gigabytes
    media.tgLimits.segmentParts = 4;
    try {
        const data = sample(media.CHUNK * 5 + 777, 5);
        const { file } = await upload(data, 2 * media.CHUNK);
        assert.equal(file.backend, 'telegram');
        const ids = file.ref.split(',');
        assert.equal(ids.length, Math.ceil(media.encSize(data.length) / (2 * MiB)));
        const ch = [...tg.channels.values()][0]!;
        assert.equal(ch.docs.get(Number(ids[1]))?.name, `template-${file.uid}-2`);
        assert.deepEqual(await media.readWhole(file), data);
        assert.deepEqual(await range(file, 2, 3), data.subarray(2 * media.CHUNK, 4 * media.CHUNK));
        await media.removeFile(file);
        assert.equal(ch.docs.has(Number(ids[0])), false);
    } finally {
        media.tgLimits.segmentParts = 3984;
    }
});

test('Nextcloud: chunked upload of 5 MiB at least, a ranged read, and Stash’s references with the folder', async () => {
    media.setFavorite(OWNER, 'nextcloud');
    const data = sample(media.CHUNK * 11 + 9, 11);
    const { file } = await upload(data, media.PIECE);
    assert.equal(file.backend, 'nextcloud');
    assert.equal(file.ref, `template-${file.uid}`);
    assert.ok(nc.files.has(`Template/template-${file.uid}`));
    assert.deepEqual(nc.chunkSizes.length, 2);
    assert.deepEqual(await range(file, 8, 10), data.subarray(8 * media.CHUNK, 11 * media.CHUNK));
    // Stash kept the folder in the reference: the same file
    assert.deepEqual(await media.readWhole({ ...file, ref: `Template/${file.ref}` }), data);
    await media.removeFile({ ...file, ref: `Template/${file.ref}` });
    assert.equal(nc.files.size, 0);
});

test('a whole small file at once goes to the favorite', async () => {
    media.setFavorite(OWNER, 'drive');
    const saved = await media.saveWhole(OWNER, sample(4000));
    assert.equal(saved?.backend, 'drive');
    assert.equal(saved?.fallback, false);
    const f = { uid: saved!.uid, owner: OWNER, size: 4000, wrapped: saved!.wrapped, backend: 'drive', ref: saved!.ref };
    assert.deepEqual(await media.readWhole(f), sample(4000));
});
