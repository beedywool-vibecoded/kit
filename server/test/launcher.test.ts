// Notifications through the Launcher: a linked account's notices go to the relay (LAUNCHER_ORIGIN,
// never a client's address) instead of its browsers; discreet unless "Show details"; one the
// Launcher didn't take goes to the browsers; 410 forgets the key and the browsers get them again.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp } from './helpers.ts';

let t: Awaited<ReturnType<typeof startApp>>;
const relayed: { url: string; key: string; payload: { title: string; body: string } }[] = [];
const pushed: string[] = [];
let relayStatus = 202;

before(async () => {
    t = await startApp({ LAUNCHER_ORIGIN: 'https://launcher.example.com' });
    const { relayer } = await import('../src/notify/launcher.ts');
    relayer.post = async (url, key, payload) => (relayed.push({ url, key, payload }), relayStatus);
    const { sender } = await import('../src/notify/send.ts');
    sender.send = async (sub) => (pushed.push(sub.endpoint), 201);
});
after(() => t.close());

const KEY = 'k'.repeat(32);
/** notifyUser doesn't wait for its sends: until they happened (2 s at most), not a fixed pause that
 *  a busy machine (tests in parallel) can outrun. */
async function until(done: () => boolean) {
    for (let i = 0; i < 100 && !done(); i++) await new Promise((r) => setTimeout(r, 20));
}

test('a linked account is notified through its Launcher, not its browsers', async () => {
    const { cookie } = await t.signIn('admin');
    const p = Buffer.alloc(65, 7).toString('base64url');
    const a = Buffer.alloc(16, 7).toString('base64url');
    const subscription = { endpoint: 'https://fcm.googleapis.com/fcm/send/l1', keys: { p256dh: p, auth: a } };
    await t.api(cookie, '/push/subscribe', { method: 'POST', body: JSON.stringify({ subscription }) });
    assert.equal(
        (await t.api(cookie, '/push/launcher', { method: 'POST', body: JSON.stringify({ key: 'short' }) })).status,
        400
    );
    assert.equal(
        (await t.api(cookie, '/push/launcher', { method: 'POST', body: JSON.stringify({ key: KEY }) })).status,
        200
    );
    assert.deepEqual(await (await t.api(cookie, '/push/launcher')).json(), {
        available: true,
        linked: true,
        details: false,
    });

    const { notifyUser } = await import('../src/notify/send.ts');
    const before = pushed.length;
    let sent = relayed.length;
    notifyUser('sub-admin-0001', {
        tag: 't',
        url: '/items',
        title: 'Milk added',
        body: 'To the list',
        neutral: 'Something changed',
    });
    await until(() => relayed.length > sent);
    assert.equal(pushed.length, before, 'no direct push while linked');
    const last = relayed.at(-1)!;
    assert.equal(last.url, 'https://launcher.example.com/api/relay');
    assert.equal(last.key, KEY);
    assert.deepEqual([last.payload.title, last.payload.body], ['Template', 'Something changed']);

    // Show details: the real title and text
    await t.api(cookie, '/push/launcher', { method: 'PUT', body: JSON.stringify({ details: true }) });
    sent = relayed.length;
    notifyUser('sub-admin-0001', {
        tag: 't',
        url: '/items',
        title: 'Milk added',
        body: 'To the list',
        neutral: 'Something changed',
    });
    await until(() => relayed.length > sent);
    assert.deepEqual([relayed.at(-1)!.payload.title, relayed.at(-1)!.payload.body], ['Milk added', 'To the list']);

    // The Launcher can't be reached: the browsers get this one all the same
    relayStatus = 0;
    const pushedBefore = pushed.length;
    notifyUser('sub-admin-0001', { tag: 't', url: '/', title: 'x', body: 'y', neutral: 'z' });
    await until(() => pushed.length > pushedBefore);
    assert.equal(pushed.length, pushedBefore + 1, 'a notice the Launcher did not take goes to the browsers');
    relayStatus = 202;

    // Unlinked in the Launcher: 410 forgets the key, the browsers get the next one
    relayStatus = 410;
    sent = relayed.length;
    notifyUser('sub-admin-0001', { tag: 't', url: '/', title: 'x', body: 'y', neutral: 'z' });
    await until(() => relayed.length > sent);
    await new Promise((r) => setTimeout(r, 20));
    relayStatus = 202;
    assert.equal(((await (await t.api(cookie, '/push/launcher')).json()) as { linked: boolean }).linked, false);
    const pushedLinked = pushed.length;
    notifyUser('sub-admin-0001', { tag: 't', url: '/', title: 'x', body: 'y', neutral: 'z' });
    await until(() => pushed.length > pushedLinked);
    assert.equal(pushed.at(-1), 'https://fcm.googleapis.com/fcm/send/l1');
});
