// The connections (server/src/storage): Google Drive through its consent and Telegram through a user
// account, both optional. What must hold: each account sees only its own connection, the refresh
// token and the session are sealed and never in an answer, a server without either says so, and
// disconnecting forgets them. Google and Telegram are fakes (fake-google.ts, fake-telegram.ts).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, USERS } from './helpers.ts';
import { fakeGoogle, SCOPE } from '../src/testing/fake-google.ts';
import { fakeTelegram } from '../src/testing/fake-telegram.ts';

const SECRET_KEY = 'a'.repeat(64);

interface Status {
    nextcloud?: unknown;
    drive: { configured: boolean; account: { email: string; error: string | null } | null };
    telegram: {
        configured: boolean;
        account: { name: string; phone: string; channel?: string; error: string | null } | null;
    };
}

let t: Awaited<ReturnType<typeof startApp>>;
let g: Awaited<ReturnType<typeof fakeGoogle>>;
const tg = fakeTelegram({
    '+15550001111': {
        user: { id: '1001', name: 'Ana Stash', username: 'ana_stash', phone: '+15550001111' },
        password: null,
    },
    '+15550002222': {
        user: { id: '1002', name: 'Bo Locked', username: 'bo_locked', phone: '+15550002222' },
        password: 'hunter2',
    },
});
let admin = '';
let friend = '';

before(async () => {
    g = await fakeGoogle();
    t = await startApp({
        ...g.env,
        TELEGRAM_API_ID: '12345',
        TELEGRAM_API_HASH: 'fakehash',
        STORAGE_SECRET_KEY: SECRET_KEY,
    });
    process.env.PUBLIC_URL = t.base;
    const { telegramClients } = await import('../src/storage/telegram.ts');
    telegramClients.create = tg.create;
    admin = (await t.signIn('admin')).cookie;
    await t.api(admin, '/admin/allowlist', { method: 'POST', body: JSON.stringify({ entry: USERS.friend.email }) });
    friend = (await t.signIn('friend')).cookie;
});

after(() => {
    t.close();
    g.close();
});

const status = async (cookie: string) => (await (await t.api(cookie, '/storage')).json()) as Status;
const post = (cookie: string, path: string, body: unknown = {}) =>
    t.api(cookie, path, { method: 'POST', body: JSON.stringify(body) });

/** Goes through the consent popup: connect -> Google -> the callback, which lands back on the app. */
async function connectDrive(cookie: string) {
    const start = await t.api(cookie, '/storage/drive/connect', { redirect: 'manual' });
    assert.equal(start.status, 302);
    const consent = new URL(start.headers.get('location')!);
    assert.equal(consent.searchParams.get('scope'), SCOPE);
    assert.equal(consent.searchParams.get('access_type'), 'offline');
    const decided = await fetch(consent, { redirect: 'manual' });
    const back = new URL(decided.headers.get('location')!);
    // The absolute URL: it already carries /api, which t.api adds itself
    const page = await fetch(back, { headers: { cookie }, redirect: 'manual' });
    return { page, text: await page.text(), back };
}

test('not set up on the server: both connections say so and refuse to start', async () => {
    const keep = {
        id: process.env.GOOGLE_CLIENT_ID,
        tg: process.env.TELEGRAM_API_ID,
    };
    delete process.env.GOOGLE_CLIENT_ID;
    delete process.env.TELEGRAM_API_ID;
    try {
        const s = await status(admin);
        assert.deepEqual(s, {
            drive: { configured: false, account: null },
            telegram: { configured: false, account: null },
            // Nextcloud needs nothing on the server: the person names their own
            nextcloud: { configured: true, account: null },
        });
        const drive = await t.api(admin, '/storage/drive/connect', { redirect: 'manual' });
        assert.equal(drive.status, 404);
        assert.equal(((await drive.json()) as { code: string }).code, 'drive_unconfigured');
        const code = await post(admin, '/storage/telegram/code', { phone: '+15550001111' });
        assert.equal(code.status, 404);
        assert.equal(((await code.json()) as { code: string }).code, 'telegram_unconfigured');
    } finally {
        process.env.GOOGLE_CLIENT_ID = keep.id;
        process.env.TELEGRAM_API_ID = keep.tg;
    }
});

test('Google Drive: the consent connects the account, the token stays sealed, disconnecting revokes it', async () => {
    const { page, text } = await connectDrive(admin);
    assert.equal(page.status, 200);
    assert.match(text, /Google Drive connected \(me@gmail\.example\)/);
    // The popup's page tells the app and closes itself
    assert.match(text, /storage-drive/);

    const s = await status(admin);
    assert.equal(s.drive.account?.email, 'me@gmail.example');
    assert.equal(s.drive.account?.error, null);

    // Sealed with the server's key, and nowhere in the answer
    const { db } = await import('../src/db.ts');
    const { unsealText } = await import('../src/storage/secret.ts');
    const row = db.prepare('SELECT refresh FROM storage_drive WHERE owner = ?').get(USERS.admin.sub) as {
        refresh: string;
    };
    const refresh = unsealText(`drive:${USERS.admin.sub}`, row.refresh);
    assert.ok(refresh && refresh.length > 10);
    assert.ok(!row.refresh.includes(refresh));
    assert.ok(!JSON.stringify(s).includes(refresh));

    assert.equal((await post(admin, '/storage/drive/disconnect')).status, 200);
    assert.equal((await status(admin)).drive.account, null);
    assert.ok(g.revoked.includes(refresh));
});

test('Google Drive: a consent that is not this session’s is refused', async () => {
    const made = await connectDrive(friend);
    const back = made.back;
    // The state was made for the friend: the admin replaying it gets the failure page, nothing stored
    const stolen = await fetch(back, { headers: { cookie: admin }, redirect: 'manual' });
    assert.equal(stolen.status, 200);
    assert.match(await stolen.text(), /expired or isn’t yours/);
    assert.equal((await status(admin)).drive.account, null);

    const noState = await t.api(friend, '/storage/drive/callback?code=x');
    assert.match(await noState.text(), /expired or isn’t yours/);
});

test('Telegram: the code signs the account in, the session stays sealed and out of every answer', async () => {
    const phone = await post(admin, '/storage/telegram/code', { phone: '+1 (555) 000-1111' });
    assert.equal(phone.status, 200);
    assert.deepEqual(await phone.json(), { step: 'code', viaApp: true });

    const wrong = await post(admin, '/storage/telegram/signin', { code: '99999' });
    assert.equal(wrong.status, 400);
    assert.equal(((await wrong.json()) as { detail: string }).detail, 'Wrong code: check it and try again.');

    const done = await post(admin, '/storage/telegram/signin', { code: '12 345' });
    const body = (await done.json()) as { step: string; telegram: { name: string } };
    assert.equal(body.step, 'done');
    assert.equal(body.telegram.name, 'Ana Stash');

    const s = await status(admin);
    assert.deepEqual(s.telegram.account, {
        name: 'Ana Stash',
        username: 'ana_stash',
        phone: '+155••••••11',
        channel: 'Template',
        error: null,
    });

    // The session: sealed in the database, in no answer
    const { db } = await import('../src/db.ts');
    const { unsealText } = await import('../src/storage/secret.ts');
    const session = [...tg.sessions.keys()][0]!;
    const row = db.prepare('SELECT session FROM storage_telegram WHERE owner = ?').get(USERS.admin.sub) as {
        session: string;
    };
    assert.equal(unsealText(`telegram:${USERS.admin.sub}`, row.session), session);
    assert.ok(!row.session.includes(session));
    assert.ok(!JSON.stringify(s).includes(session) && !JSON.stringify(body).includes(session));

    assert.equal((await post(admin, '/storage/telegram/disconnect')).status, 200);
    assert.equal((await status(admin)).telegram.account, null);
    assert.ok(tg.loggedOut.includes(session));
});

test('Telegram: two-step verification asks for the password; a sign-in left half-way expires', async () => {
    const sent = await post(friend, '/storage/telegram/code', { phone: '+15550002222' });
    assert.deepEqual(await sent.json(), { step: 'code', viaApp: true });
    const twoStep = await post(friend, '/storage/telegram/signin', { code: '12345' });
    assert.deepEqual(await twoStep.json(), { step: 'password', hint: 'the usual one' });

    const wrong = await post(friend, '/storage/telegram/password', { password: 'nope' });
    assert.equal(wrong.status, 400);
    assert.equal(((await wrong.json()) as { detail: string }).detail, 'Wrong password.');

    const ok = await post(friend, '/storage/telegram/password', { password: 'hunter2' });
    assert.equal(((await ok.json()) as { telegram: { name: string } }).telegram.name, 'Bo Locked');

    // A code with no sign-in waiting: the sign-in is gone
    const nothing = await post(friend, '/storage/telegram/signin', { code: '12345' });
    assert.equal(nothing.status, 409);
    assert.equal(((await nothing.json()) as { code: string }).code, 'telegram_login_gone');
});

test('each account sees only its own connections', async () => {
    const mine = await status(friend);
    assert.equal(mine.telegram.account?.name, 'Bo Locked');
    assert.equal(mine.drive.account?.email, 'me@gmail.example');

    // The friend disconnects: the admin's own connections stay
    await post(friend, '/storage/telegram/disconnect');
    await post(friend, '/storage/drive/disconnect');
    const theirs = await status(friend);
    assert.equal(theirs.telegram.account, null);
    assert.equal(theirs.drive.account, null);
});

test('Telegram with channel: false: signing in makes no channel (an app keeping its files elsewhere)', async () => {
    const { configureTelegram } = await import('../src/storage/telegram.ts');
    await configureTelegram({ channel: false });
    try {
        const before = tg.channels.size;
        await post(admin, '/storage/telegram/code', { phone: '+15550001111' });
        const done = await post(admin, '/storage/telegram/signin', { code: '12345' });
        assert.equal(((await done.json()) as { step: string }).step, 'done');
        assert.equal(tg.channels.size, before);
        assert.equal((await status(admin)).telegram.account?.channel, '');
        await post(admin, '/storage/telegram/disconnect');
    } finally {
        await configureTelegram({ channel: true });
    }
});
