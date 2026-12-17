// The Nextcloud connection (server/src/storage/nextcloud.ts): Login Flow v2 against a fake Nextcloud
// (fake-nextcloud.ts). What must hold: the server polls until access is granted, the app password is
// sealed and never in an answer, the app gets its own folder, WebDAV calls stay inside it (Range
// included), a revoked password marks the connection broken, disconnecting deletes the app password,
// and each account sees only its own connection. The fake listens on http://127.0.0.1, so the
// development allowance is on, except in the test that checks the guard.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, USERS } from './helpers.ts';
import { fakeNextcloud } from '../src/testing/fake-nextcloud.ts';

let t: Awaited<ReturnType<typeof startApp>>;
let nc: Awaited<ReturnType<typeof fakeNextcloud>>;
let admin = '';
let friend = '';

interface Account {
    server: string;
    user: string;
    name: string;
    email: string;
    error: string | null;
}

before(async () => {
    nc = await fakeNextcloud();
    t = await startApp({ STORAGE_SECRET_KEY: 'b'.repeat(64), NEXTCLOUD_ALLOW_LOCAL: '1', NODE_ENV: 'test' });
    const { timing } = await import('../src/storage/nextcloud.ts');
    timing.poll = 30;
    admin = (await t.signIn('admin')).cookie;
    await t.api(admin, '/admin/allowlist', { method: 'POST', body: JSON.stringify({ entry: USERS.friend.email }) });
    friend = (await t.signIn('friend')).cookie;
});

after(() => {
    t.close();
    nc.close();
});

const post = (cookie: string, path: string, body: unknown = {}) =>
    t.api(cookie, path, { method: 'POST', body: JSON.stringify(body) });
const account = async (cookie: string) =>
    (
        (await (await t.api(cookie, '/storage')).json()) as {
            nextcloud: { configured: boolean; account: Account | null };
        }
    ).nextcloud;
const flow = async (cookie: string) =>
    (await (await t.api(cookie, '/storage/nextcloud/flow')).json()) as {
        state: string;
        detail?: string;
        nextcloud?: Account;
    };

async function waitFlow(cookie: string) {
    for (let i = 0; i < 100; i++) {
        const f = await flow(cookie);
        if (f.state !== 'waiting') return f;
        await new Promise((r) => setTimeout(r, 20));
    }
    throw new Error('the flow never ended');
}

async function connect(cookie: string) {
    const start = await post(cookie, '/storage/nextcloud/start', { server: `${nc.base}/index.php/apps/files/` });
    assert.equal(start.status, 200);
    const { login } = (await start.json()) as { login: string };
    assert.ok(login.startsWith(`${nc.base}/login/v2/flow/`));
    // Not granted yet: still waiting, nothing stored
    await new Promise((r) => setTimeout(r, 80));
    assert.equal((await flow(cookie)).state, 'waiting');
    nc.grant();
    return waitFlow(cookie);
}

test('the guard: without the development allowance, local and http addresses are refused', async () => {
    process.env.NEXTCLOUD_ALLOW_LOCAL = '0';
    try {
        const r = await post(admin, '/storage/nextcloud/start', { server: nc.base });
        assert.equal(r.status, 400);
        assert.equal(((await r.json()) as { detail: string }).detail, 'Use an https:// address.');
        const local = await post(admin, '/storage/nextcloud/start', { server: 'https://127.0.0.1:1' });
        assert.equal(((await local.json()) as { code: string }).code, 'address_invalid');
    } finally {
        process.env.NEXTCLOUD_ALLOW_LOCAL = '1';
    }
    // Never in production, whatever the variable says
    process.env.NODE_ENV = 'production';
    try {
        const r = await post(admin, '/storage/nextcloud/start', { server: nc.base });
        assert.equal(r.status, 400);
    } finally {
        process.env.NODE_ENV = 'test';
    }
});

test('an address without a Nextcloud says so', async () => {
    const r = await post(admin, '/storage/nextcloud/start', { server: `${t.base}/nothing` });
    assert.equal(r.status, 400);
    assert.equal(((await r.json()) as { detail: string }).detail, 'No Nextcloud found at this address.');
    // Nothing listening: said as it is, not hidden behind "Internal error"
    const none = await post(admin, '/storage/nextcloud/start', { server: 'http://127.0.0.1:1' });
    assert.equal(none.status, 400);
    assert.equal(((await none.json()) as { detail: string }).detail, 'No Nextcloud answers at this address.');
});

test('Login Flow v2 connects the account; the app password stays sealed; the app gets its folder', async () => {
    assert.deepEqual(await account(admin), { configured: true, account: null });
    const done = await connect(admin);
    assert.equal(done.state, 'done');
    assert.equal(done.nextcloud?.name, 'Ana Cloud');
    // Reported once, then forgotten
    assert.equal((await flow(admin)).state, 'none');

    const s = await account(admin);
    assert.deepEqual(
        { ...s.account, connected: undefined },
        {
            server: nc.base.replace('http://', ''),
            user: 'ana',
            name: 'Ana Cloud',
            email: 'ana@cloud.example',
            error: null,
            connected: undefined,
        }
    );
    assert.ok(nc.folders.has('Template/'));

    const { db } = await import('../src/db.ts');
    const { unsealText } = await import('../src/storage/secret.ts');
    const row = db.prepare('SELECT secret FROM storage_nextcloud WHERE owner = ?').get(USERS.admin.sub) as {
        secret: string;
    };
    const { password } = JSON.parse(unsealText(`nextcloud:${USERS.admin.sub}`, row.secret)!) as { password: string };
    assert.ok(password.length > 10);
    assert.ok(!row.secret.includes(password));
    assert.ok(!JSON.stringify(s).includes(password) && !JSON.stringify(done).includes(password));
});

test('WebDAV inside the app folder: folders, store, read a range, delete; ".." is refused', async () => {
    const { nextcloudFetch, nextcloudMkdir } = await import('../src/storage/nextcloud.ts');
    const owner = USERS.admin.sub;
    // No folder is made on the way: a PUT into a missing one fails, nextcloudMkdir makes each level
    assert.equal((await nextcloudFetch(owner, 'notes/a/b.txt', { method: 'PUT', body: 'x' })).status, 404);
    await nextcloudMkdir(owner, 'notes/a');
    await nextcloudMkdir(owner, 'notes/a');
    assert.ok(nc.folders.has('Template/notes/a/'));
    const put = await nextcloudFetch(owner, 'notes/hello world.txt', { method: 'PUT', body: 'hello, nextcloud' });
    assert.equal(put.status, 201);
    assert.equal(nc.files.get('Template/notes/hello world.txt')?.toString(), 'hello, nextcloud');

    const all = await nextcloudFetch(owner, 'notes/hello world.txt');
    assert.equal(await all.text(), 'hello, nextcloud');
    const part = await nextcloudFetch(owner, 'notes/hello world.txt', { headers: { range: 'bytes=7-' } });
    assert.equal(part.status, 206);
    assert.equal(await part.text(), 'nextcloud');

    assert.equal((await nextcloudFetch(owner, 'notes/hello world.txt', { method: 'DELETE' })).status, 204);
    assert.equal((await nextcloudFetch(owner, 'notes/hello world.txt')).status, 404);
    await assert.rejects(nextcloudFetch(owner, '../secret.txt'), /Invalid path/);
    // A sibling app's folder, asked for by name; nothing above it
    const sibling = (path: string, init = {}) => nextcloudFetch(owner, path, init, 5000, 'Carry');
    assert.equal((await sibling('', { method: 'MKCOL' })).status, 201);
    assert.equal((await sibling('a.json', { method: 'PUT', body: '1' })).status, 201);
    const tag = (await sibling('a.json')).headers.get('etag')!;
    assert.equal((await sibling('a.json', { method: 'PUT', body: '2', headers: { 'if-match': tag } })).status, 204);
    assert.equal((await sibling('a.json', { method: 'PUT', body: '3', headers: { 'if-match': tag } })).status, 412);
    await assert.rejects(nextcloudFetch(owner, 'x', {}, 5000, '..'), /Invalid path/);
    await assert.rejects(nextcloudFetch(owner, 'x', {}, 5000, 'a/b'), /Invalid path/);
});

test('a revoked app password marks the connection broken', async () => {
    const { nextcloudFetch } = await import('../src/storage/nextcloud.ts');
    nc.revokeAll();
    await assert.rejects(nextcloudFetch(USERS.admin.sub, 'x.txt'), /connect it again in Settings/);
    assert.equal((await account(admin)).account?.error, 'Nextcloud refused access: connect it again.');
    // Connecting again mends it
    assert.equal((await connect(admin)).state, 'done');
    assert.equal((await account(admin)).account?.error, null);
});

test('each account sees its own; disconnecting deletes the app password at Nextcloud', async () => {
    assert.equal((await account(friend)).account, null);
    assert.equal((await connect(friend)).state, 'done');
    assert.equal((await account(friend)).account?.user, 'ana');

    const before = nc.revoked.length;
    assert.equal((await post(friend, '/storage/nextcloud/disconnect')).status, 200);
    assert.equal((await account(friend)).account, null);
    assert.equal(nc.revoked.length, before + 1);
    // The admin's own connection stays
    assert.equal((await account(admin)).account?.error, null);
});

test('a sign-in can be cancelled', async () => {
    await post(friend, '/storage/nextcloud/start', { server: nc.base });
    assert.equal((await flow(friend)).state, 'waiting');
    await post(friend, '/storage/nextcloud/cancel');
    assert.equal((await flow(friend)).state, 'none');
});
