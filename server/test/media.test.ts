// The encrypted media pipeline (server/src/media) on storages kept in memory: what must hold is
// that a storage only ever sees ciphertext, a chunk opens only as itself, a file uploaded in pieces
// reads back whole and by any byte range, the favorite storage is tried first and the next one when
// it fails, and the server answers Range requests the way browsers and video players expect.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import express from 'express';

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), 'kit-media-'));
process.env.STORAGE_SECRET_KEY = 'c'.repeat(64);
await import('./app/app.ts');
const media = await import('../src/media/index.ts');
const { errorHandler } = await import('../src/index.ts');
const { CHUNK, ENC_CHUNK, PIECE } = media;

const OWNER = 'sub-owner';

/** A storage in memory: takes pieces in multiples of `unit` (like Drive's 256 KiB), counts its reads. */
function memBackend(id: string, unit = 256 * 1024) {
    const files = new Map<string, Buffer>();
    const uploads = new Map<string, Buffer[]>();
    const state = { failBegin: false, failPush: false, connected: true, reads: 0, received: [] as Buffer[] };
    const b: import('../src/media/index.ts').Backend = {
        id,
        label: id,
        ready: () => state.connected,
        connected: () => state.connected,
        async begin(_owner, uid) {
            if (state.failBegin) throw new Error(`${id} refuses`);
            const s = `${id}:${uid}:${uploads.size}`;
            uploads.set(s, []);
            return s;
        },
        async push(_owner, uid, st, pending, final) {
            if (state.failPush) throw new Error(`${id} is down`);
            const parts = uploads.get(st.session);
            assert.ok(parts, 'an open upload');
            const n = final ? pending.length : pending.length - (pending.length % unit);
            parts.push(Buffer.from(pending.subarray(0, n)));
            state.received.push(Buffer.from(pending.subarray(0, n)));
            const sent = st.sent + n;
            if (!final) return { sent, rest: pending.subarray(n), ref: null, session: st.session };
            const all = Buffer.concat(parts);
            assert.equal(all.length, st.total, 'the whole encrypted file');
            files.set(uid, all);
            return { sent, rest: Buffer.alloc(0), ref: uid, session: st.session };
        },
        async *read(_owner, ref, start, end) {
            state.reads++;
            const f = files.get(ref);
            if (!f) throw new Error('missing');
            // In small pieces, like a network answer
            for (let p = start; p <= end; p += 100_000) yield f.subarray(p, Math.min(end + 1, p + 100_000));
        },
        async remove(_owner, ref) {
            files.delete(ref);
        },
    };
    return { b, files, state };
}

const one = memBackend('one');
const two = memBackend('two');

/** Some bytes that look like nothing in particular, so a leak of plaintext would show. */
const sample = (n: number) => {
    const b = Buffer.alloc(n);
    for (let i = 0; i < n; i++) b[i] = (i * 31 + (i >> 8)) & 0xff;
    return b;
};

before(() => {
    media.registerBackend(one.b);
    media.registerBackend(two.b);
    media.setBackendOrder(['one', 'two']);
});

/** Uploads `data` in pieces as the browser would; returns the stored file. */
async function upload(data: Buffer, piece = PIECE) {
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
    media.checkComplete(row, ref);
    return { opened, file: { ...row, backend: row.dest, ref, mime: 'video/mp4', name: 'Beach day.mp4' } };
}

test('a chunk opens only as itself: its file, its index, its key', () => {
    const fk = media.newFileKey();
    const plain = sample(CHUNK * 2 + 5);
    const enc = media.encryptRun(fk, 'u1', 0, plain);
    assert.equal(enc.length, media.encSize(plain.length));
    assert.equal(media.chunkCount(plain.length), 3);
    const span = media.encSpan(plain.length, 2);
    assert.deepEqual(span, { start: 2 * ENC_CHUNK, length: 5 + 16 });
    const second = enc.subarray(ENC_CHUNK, 2 * ENC_CHUNK);
    assert.deepEqual(media.decryptChunk(fk, 'u1', 1, second), plain.subarray(CHUNK, 2 * CHUNK));
    assert.throws(() => media.decryptChunk(fk, 'u1', 0, second));
    assert.throws(() => media.decryptChunk(fk, 'u2', 1, second));
    assert.throws(() => media.decryptChunk(media.newFileKey(), 'u1', 1, second));
    // The wrapped key is bound to its file too
    const wrapped = media.wrapKey('u1', fk);
    assert.deepEqual(media.unwrapKey('u1', wrapped).key, fk.key);
    assert.throws(() => media.unwrapKey('u2', wrapped));
});

test('Range headers: a start, an end, a suffix, nonsense ignored, past the end refused', () => {
    assert.equal(media.parseRange(undefined, 100), null);
    assert.deepEqual(media.parseRange('bytes=10-19', 100), [10, 19]);
    assert.deepEqual(media.parseRange('bytes=90-', 100), [90, 99]);
    assert.deepEqual(media.parseRange('bytes=-10', 100), [90, 99]);
    assert.deepEqual(media.parseRange('bytes=0-1000', 100), [0, 99]);
    assert.equal(media.parseRange('bytes=-', 100), null);
    assert.equal(media.parseRange('items=0-1', 100), null);
    assert.equal(media.parseRange('bytes=100-', 100), 'bad');
    assert.equal(media.parseRange('bytes=20-10', 100), 'bad');
});

test('uploaded in pieces, read back whole and by range; the storage never sees the plaintext', async () => {
    const data = sample(PIECE * 2 + CHUNK + 1234);
    const { file } = await upload(data);
    assert.equal(file.backend, 'one');
    const stored = one.files.get(file.uid)!;
    assert.equal(stored.length, media.encSize(data.length));
    assert.equal(stored.indexOf(data.subarray(5000, 5064)), -1, 'no plaintext on the storage');
    assert.deepEqual(await media.readWhole(file), data);
    const parts: Buffer[] = [];
    for await (const c of media.plainChunks(file, 9, 10, AbortSignal.timeout(5000))) parts.push(c);
    assert.deepEqual(Buffer.concat(parts), data.subarray(9 * CHUNK, 11 * CHUNK));
    await media.removeFile(file);
    assert.equal(one.files.has(file.uid), false);
});

test('pieces: in order, sent twice taken once, whole chunks, one at a time', async () => {
    const data = sample(CHUNK * 3);
    const opened = (await media.openUpload(OWNER, data.length))!;
    const row = {
        uid: opened.uid,
        owner: OWNER,
        size: data.length,
        wrapped: opened.wrapped,
        dest: opened.backend as string,
        received: 0,
        sent: 0,
        session: opened.session as string | null,
    };
    await assert.rejects(media.receivePiece(row, CHUNK, data.subarray(CHUNK, 2 * CHUNK)), { status: 409 });
    await assert.rejects(media.receivePiece(row, 0, data.subarray(0, CHUNK - 1)), { status: 400 });
    await assert.rejects(media.receivePiece(row, 0, sample(PIECE + CHUNK)), { status: 400 });
    const first = await media.receivePiece(row, 0, data.subarray(0, CHUNK));
    assert.equal(first.received, CHUNK);
    const after1 = { ...row, received: first.received, sent: first.sent, session: first.session };
    const again = await media.receivePiece(after1, 0, data.subarray(0, CHUNK));
    assert.equal(again.again, true);
    // Two pieces at once on the same upload: the second is told to wait
    const a = media.receivePiece(after1, CHUNK, data.subarray(CHUNK, 2 * CHUNK));
    await assert.rejects(media.receivePiece(after1, CHUNK, data.subarray(CHUNK, 2 * CHUNK)), { status: 409 });
    await a;
    assert.throws(() => media.checkComplete(after1, null), { status: 409 });
    // A session sealed for another file is no session
    await assert.rejects(
        media.receivePiece({ ...after1, uid: 'f'.repeat(32), received: 0, sent: 0 }, 0, data.subarray(0, CHUNK)),
        { status: 409 }
    );
    media.forgetPiece(row.uid);
});

test('the favorite first; when it fails on the first piece, the next storage takes the file', async () => {
    assert.equal(media.favoriteOf(OWNER), 'one');
    media.setFavorite(OWNER, 'two');
    assert.equal(media.favoriteOf(OWNER), 'two');
    assert.deepEqual(
        media.storageOrder(OWNER).map((b) => b.id),
        ['two', 'one']
    );
    two.state.failPush = true;
    const data = sample(CHUNK + 10);
    const { opened, file } = await upload(data);
    assert.equal(opened.backend, 'two');
    assert.equal(opened.fallback, false);
    assert.equal(file.backend, 'one', 'moved on the first piece');
    assert.deepEqual(await media.readWhole(file), data);
    two.state.failPush = false;
    // A favorite that refuses a new file outright: the next one, said as a fallback
    two.state.failBegin = true;
    const saved = await media.saveWhole(OWNER, sample(100));
    assert.equal(saved?.backend, 'one');
    assert.equal(saved?.fallback, true);
    two.state.failBegin = false;
    media.setFavorite(OWNER, 'one');
    // Nowhere to keep it: null, the app says it its own way
    one.state.connected = false;
    two.state.connected = false;
    assert.equal(media.hasStorage(OWNER), false);
    assert.equal(await media.openUpload(OWNER, 10), null);
    assert.equal(await media.saveWhole(OWNER, sample(10)), null);
    one.state.connected = true;
    two.state.connected = true;
    // The first storage an account connects becomes its favorite
    media.connectedNow('sub-new', 'two');
    assert.equal(media.favoriteOf('sub-new'), 'one');
});

test('sizes, types and names from the client are checked', () => {
    assert.equal(media.kindOf('image/JPEG'), 'image');
    assert.equal(media.kindOf('video/mp4'), 'video');
    assert.throws(() => media.kindOf('image/svg+xml'), { status: 415 });
    assert.throws(() => media.kindOf('text/html'), { status: 415 });
    assert.equal(media.checkSize('12'), 12);
    assert.throws(() => media.checkSize(0), { status: 400 });
    assert.throws(() => media.checkSize(21 * 1024 ** 3), { status: 413, message: /20 GB/ });
    assert.equal(media.cleanFileName('  a\u0000b.jpg\n'), 'ab.jpg');
    assert.equal(media.cleanFileName(42), 'Untitled');
    // Thumbnails: sealed to their file, typed from their bytes
    const webp = Buffer.concat([Buffer.from('RIFF0000WEBP'), sample(50)]);
    const t = media.sealThumb('u9', webp);
    assert.equal(t.mime, 'image/webp');
    assert.deepEqual(media.openThumb('u9', t.thumb), webp);
    assert.throws(() => media.openThumb('u8', t.thumb));
    assert.deepEqual(media.sealThumb('u9', Buffer.from('<svg/>')), { thumb: null, mime: null });
    assert.throws(() => media.thumbMime(sample(media.THUMB_MAX + 1)), { status: 413 });
});

test('the disk cache (CACHE_MAX_MB) keeps chunks read: read again, the storage is not asked', async () => {
    const data = sample(CHUNK * 3);
    const { file } = await upload(data);
    process.env.CACHE_MAX_MB = '8';
    try {
        const reads = one.state.reads;
        assert.deepEqual(await media.readWhole(file), data);
        assert.equal(one.state.reads, reads + 1);
        assert.deepEqual(await media.readWhole(file), data);
        assert.equal(one.state.reads, reads + 1, 'every chunk came from the cache');
        assert.ok(media.cacheUsed() >= media.encSize(data.length));
        await media.removeFile(file);
        assert.equal(media.cacheHas(file.uid, 0), false);
    } finally {
        delete process.env.CACHE_MAX_MB;
    }
});

let server: Server;
let base = '';
const served = new Map<string, import('../src/media/index.ts').ServedFile>();

before(async () => {
    const app = express();
    app.get('/f/:uid', (req, res, next) => {
        media.sendFile(req, res, served.get(req.params.uid)!).catch(next);
    });
    app.use(errorHandler);
    server = app.listen(0, '127.0.0.1');
    await new Promise((r) => server.once('listening', r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(() => server?.close());

test('sendFile: whole, a range, an open range sliced, a bad range, a download, HEAD', async () => {
    const data = sample(media.SLICE + 3 * CHUNK);
    const { file } = await upload(data);
    served.set(file.uid, file);
    const whole = await fetch(`${base}/f/${file.uid}`);
    assert.equal(whole.status, 200);
    assert.equal(whole.headers.get('accept-ranges'), 'bytes');
    assert.equal(whole.headers.get('etag'), `"${file.uid}"`);
    assert.match(whole.headers.get('content-security-policy') ?? '', /sandbox/);
    assert.deepEqual(Buffer.from(await whole.arrayBuffer()), data);

    const part = await fetch(`${base}/f/${file.uid}`, { headers: { range: `bytes=${CHUNK - 5}-${CHUNK + 4}` } });
    assert.equal(part.status, 206);
    assert.equal(part.headers.get('content-range'), `bytes ${CHUNK - 5}-${CHUNK + 4}/${data.length}`);
    assert.deepEqual(Buffer.from(await part.arrayBuffer()), data.subarray(CHUNK - 5, CHUNK + 5));

    const open = await fetch(`${base}/f/${file.uid}`, { headers: { range: 'bytes=100-' } });
    assert.equal(open.status, 206);
    assert.equal(open.headers.get('content-range'), `bytes 100-${100 + media.SLICE - 1}/${data.length}`);
    assert.equal((await open.arrayBuffer()).byteLength, media.SLICE);

    const bad = await fetch(`${base}/f/${file.uid}`, { headers: { range: `bytes=${data.length}-` } });
    assert.equal(bad.status, 416);
    assert.equal(bad.headers.get('content-range'), `bytes */${data.length}`);
    assert.match(((await bad.json()) as { detail: string }).detail, /does not exist/);

    const dl = await fetch(`${base}/f/${file.uid}?download=1`, { method: 'HEAD' });
    assert.equal(
        dl.headers.get('content-disposition'),
        `attachment; filename="Beach day.mp4"; filename*=UTF-8''Beach%20day.mp4`
    );
    assert.equal(
        media.disposition('été "x".jpg'),
        `attachment; filename="_t_ _x_.jpg"; filename*=UTF-8''%C3%A9t%C3%A9%20%22x%22.jpg`
    );
});

test('sendFile: a storage failing before the first byte is a clean error, not a broken file', async () => {
    const { file } = await upload(sample(CHUNK));
    one.files.delete(file.uid);
    served.set(file.uid, file);
    const res = await fetch(`${base}/f/${file.uid}`);
    assert.equal(res.status, 500);
    assert.match(res.headers.get('content-type') ?? '', /json/);
    assert.notEqual(res.headers.get('etag'), `"${file.uid}"`);
    assert.equal(res.headers.get('content-range'), null);
    assert.equal(res.headers.get('content-security-policy')?.includes('sandbox') ?? false, false);
});

test('a file not stored yet is not read', async () => {
    const f = { uid: 'x', owner: OWNER, size: 10, wrapped: Buffer.alloc(0), backend: null, ref: null };
    await assert.rejects(media.readWhole(f), /not stored yet/);
});
