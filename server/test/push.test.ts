// Push subscriptions: only browsers' push services, per account, test notification, discreet text
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp } from './helpers.ts';

let t: Awaited<ReturnType<typeof startApp>>;
const sent: { endpoint: string; payload: string }[] = [];
before(async () => {
    t = await startApp();
    const { sender } = await import('../src/notify/send.ts');
    sender.send = async (sub, payload) => (sent.push({ endpoint: sub.endpoint, payload }), 201);
});
after(() => t.close());

const key = (n: number) => Buffer.alloc(n, 7).toString('base64url');
const sub = (endpoint: string) => ({ subscription: { endpoint, keys: { p256dh: key(65), auth: key(16) } } });

test('only push services are accepted', async () => {
    const { cookie } = await t.signIn('admin');
    for (const bad of [
        'http://fcm.googleapis.com/x',
        'https://127.0.0.1/x',
        'https://evil.example.com/x',
        'nope',
        // web-push's older URL parser would send these to 10.0.0.5
        'https://10.0.0.5;.push.apple.com/x',
        'https://10.0.0.5%3B.push.apple.com/x',
        'https://fcm.googleapis.com:443/x',
        'https://FCM.googleapis.com/x',
    ])
        assert.equal(
            (await t.api(cookie, '/push/subscribe', { method: 'POST', body: JSON.stringify(sub(bad)) })).status,
            400,
            bad
        );
});

test('subscribe, status, test notification (discreet), unsubscribe', async () => {
    const { cookie } = await t.signIn('admin');
    const endpoint = 'https://fcm.googleapis.com/fcm/send/abc';
    assert.equal(
        (await t.api(cookie, '/push/subscribe', { method: 'POST', body: JSON.stringify(sub(endpoint)) })).status,
        200
    );
    assert.deepEqual(
        await (await t.api(cookie, '/push/status', { method: 'POST', body: JSON.stringify({ endpoint }) })).json(),
        { subscribed: true, details: false }
    );
    assert.equal(
        (await t.api(cookie, '/push/test', { method: 'POST', body: JSON.stringify({ endpoint }) })).status,
        200
    );
    assert.equal(JSON.parse(sent.at(-1)!.payload).title, 'Template');
    const { notifyUser } = await import('../src/notify/send.ts');
    notifyUser('sub-admin-0001', {
        tag: 't',
        url: '/',
        title: 'Secret title',
        body: 'Secret body',
        neutral: 'Something changed',
    });
    await new Promise((r) => setTimeout(r, 50));
    assert.deepEqual(JSON.parse(sent.at(-1)!.payload), {
        title: 'Template',
        body: 'Something changed',
        tag: 't',
        url: '/',
    });
    await t.api(cookie, '/push/unsubscribe', { method: 'POST', body: JSON.stringify({ endpoint }) });
    assert.equal(
        (await (await t.api(cookie, '/push/status', { method: 'POST', body: JSON.stringify({ endpoint }) })).json())
            .subscribed,
        false
    );
});

test("an app's own subscription store takes every read and write (Parcel, Lock)", async () => {
    const { usePushStore, sqlPushStore, saveSub, subsOf } = await import('../src/notify/store.ts');
    const { notifyUser } = await import('../src/notify/send.ts');
    type Saved = { endpoint: string; p256dh: string; auth: string; details: boolean };
    const own = new Map<string, Saved>();
    const toSub = (s: Saved) => ({ ...s, userSub: 'link:abc' });
    usePushStore({
        saveSub: (_user, s) => void own.set(s.endpoint, s),
        getSub: (_user, endpoint) => (own.has(endpoint) ? toSub(own.get(endpoint)!) : null),
        subsOf: () => [...own.values()].map(toSub),
        deleteSub: (_user, endpoint) => void own.delete(endpoint),
        dropEndpoint: (endpoint) => void own.delete(endpoint),
        markSent: () => undefined,
        subscribedOwners: () => (own.size ? ['link:abc'] : []),
    });
    try {
        saveSub('link:abc', {
            endpoint: 'https://fcm.googleapis.com/fcm/send/own',
            p256dh: key(65),
            auth: key(16),
            details: true,
        });
        assert.equal(own.size, 1);
        assert.equal(subsOf('link:abc')[0]?.endpoint, 'https://fcm.googleapis.com/fcm/send/own');
        notifyUser('link:abc', {
            tag: 'p',
            url: '/',
            title: 'Parcel',
            body: 'Delivered.',
            neutral: 'Something changed',
        });
        await new Promise((r) => setTimeout(r, 50));
        assert.equal(sent.at(-1)?.endpoint, 'https://fcm.googleapis.com/fcm/send/own');
    } finally {
        usePushStore(sqlPushStore);
    }
});

test('detailsDefault: what /status says for a browser not subscribed yet', async () => {
    const express = (await import('express')).default;
    const { notifyRouter } = await import('../src/notify/index.ts');
    const status = async (opts: { detailsDefault?: boolean }) => {
        const app = express();
        app.use(express.json());
        app.use('/push', notifyRouter({ ...opts, ownerOf: () => 'device' }));
        const server = app.listen(0);
        await new Promise((r) => server.once('listening', r));
        try {
            const { port } = server.address() as { port: number };
            const r = await fetch(`http://127.0.0.1:${port}/push/status`, {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ endpoint: 'https://fcm.googleapis.com/fcm/send/new' }),
            });
            return r.json();
        } finally {
            server.close();
        }
    };
    assert.deepEqual(await status({}), { subscribed: false, details: false });
    assert.deepEqual(await status({ detailsDefault: true }), { subscribed: false, details: true });
});
