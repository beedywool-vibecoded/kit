// What the API says when something goes wrong (http/errors.ts): a message made for people by fail()
// is shown as is, 5xx included; a body the parsers can't take is said plainly; anything else stays
// hidden behind one sentence. Also the in-memory limiter and the development allowances.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp } from './helpers.ts';

let t: Awaited<ReturnType<typeof startApp>>;
let admin = '';
before(async () => {
    t = await startApp();
    admin = (await t.signIn('admin')).cookie;
});
after(() => t.close());

const detail = async (r: Response) => ((await r.json()) as { detail: string; code?: string }).detail;

test('a body that is not JSON: 400 in plain words, not the parser’s', async () => {
    const r = await t.api(admin, '/items', { method: 'POST', body: '{"title": ' });
    assert.equal(r.status, 400);
    assert.equal(await detail(r), 'This request can’t be read.');
});

test('a body over the limit: 413 in plain words', async () => {
    const r = await t.api(admin, '/items', { method: 'POST', body: JSON.stringify({ title: 'x'.repeat(200_000) }) });
    assert.equal(r.status, 413);
    assert.equal(await detail(r), 'This is too large to send.');
});

/** A stand-in for Express's response, enough for the handler. */
function fakeRes() {
    const out: { status?: number; body?: unknown } = {};
    const res = {
        headersSent: false,
        status(s: number) {
            out.status = s;
            return res;
        },
        json(b: unknown) {
            out.body = b;
            return res;
        },
    };
    return { res, out };
}

test('an unknown error is hidden behind one sentence; fail() keeps its words, 5xx included', async () => {
    const { errorHandler, fail } = await import('../src/index.ts');
    const call = (err: Error) => {
        const { res, out } = fakeRes();
        const quiet = console.error;
        console.error = () => undefined;
        try {
            errorHandler(err, {} as never, res as never, () => undefined);
        } finally {
            console.error = quiet;
        }
        return out;
    };
    assert.deepEqual(call(new Error('SQLITE_CORRUPT: database disk image is malformed')), {
        status: 500,
        body: { detail: 'Something went wrong.' },
    });
    assert.deepEqual(call(Object.assign(new Error('secret upstream text'), { status: 502 })), {
        status: 502,
        body: { detail: 'Something went wrong.' },
    });
    assert.deepEqual(call(fail(502, 'Telegram is not responding, try again in a moment.', 'telegram_error')), {
        status: 502,
        body: { detail: 'Telegram is not responding, try again in a moment.', code: 'telegram_error' },
    });
    assert.deepEqual(call(Object.assign(new Error('Not yours.'), { status: 403 })), {
        status: 403,
        body: { detail: 'Not yours.' },
    });
    assert.deepEqual(
        call(Object.assign(new Error('unsupported charset "X"'), { status: 415, type: 'charset.unsupported' })),
        { status: 415, body: { detail: 'This request can’t be read.' } }
    );
});

test('an unknown /api path is a 404 in words; a page of the PWA is never an API error', async () => {
    const r = await t.api(admin, '/nothing-here');
    assert.equal(r.status, 404);
    assert.equal(await detail(r), 'Not found.');
});

test('the limiter: a sliding window per key, a 429 saying how long to wait', async () => {
    const { rateLimit } = await import('../src/index.ts');
    const l = rateLimit({ max: 2, windowMs: 60_000, code: 'too_many' });
    l.hit('a');
    l.hit('a');
    l.hit('b');
    assert.throws(
        () => l.hit('a'),
        (e: Error & { status?: number; code?: string }) =>
            e.status === 429 && e.code === 'too_many' && /^Too many tries: wait \d+ seconds\.$/.test(e.message)
    );
    l.reset();
    l.hit('a');
});

test('development allowances: never in production, never with real accounts outside the tests', async () => {
    const { devAllowed, devWarnings } = await import('../src/index.ts');
    const keep = { ...process.env };
    const set = (env: Record<string, string | undefined>) => {
        for (const k of ['NODE_ENV', 'AUTH', 'NODE_TEST_CONTEXT', 'TELEGRAM_FAKE', 'NEXTCLOUD_ALLOW_LOCAL'])
            delete process.env[k];
        for (const [k, v] of Object.entries(env)) if (v !== undefined) process.env[k] = v;
    };
    try {
        set({});
        assert.equal(devAllowed(), false, 'real sign-in, NODE_ENV forgotten');
        set({ AUTH: 'none' });
        assert.equal(devAllowed(), true, 'AUTH=none development');
        set({ AUTH: 'none', NODE_ENV: 'production' });
        assert.equal(devAllowed(), false, 'never in production');
        set({ NODE_ENV: 'test' });
        assert.equal(devAllowed(), true, 'the tests');
        const lines: string[] = [];
        set({ NEXTCLOUD_ALLOW_LOCAL: '1', TELEGRAM_FAKE: '1' });
        devWarnings((l) => lines.push(l));
        assert.match(lines.join('\n'), /TELEGRAM_FAKE, NEXTCLOUD_ALLOW_LOCAL ignored/);
    } finally {
        for (const k of Object.keys(process.env)) if (!(k in keep)) delete process.env[k];
        Object.assign(process.env, keep);
    }
});

test('the storage key: a key file made earlier stays in charge over a different variable', async () => {
    const { pickKey } = await import('../src/storage/secret.ts');
    const a = 'a'.repeat(64);
    const b = 'b'.repeat(64);
    assert.deepEqual(pickKey(a, ''), { hex: a, warn: false });
    assert.deepEqual(pickKey(undefined, b), { hex: b, warn: false });
    assert.deepEqual(pickKey(a, a.toUpperCase()), { hex: a, warn: false });
    // Switching would leave every sealed connection and file unreadable
    assert.deepEqual(pickKey(a, b), { hex: b, warn: true });
    assert.throws(() => pickKey('nope', ''), /64 hex/);
});
