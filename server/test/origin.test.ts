// A write that carries the cookie must come from the app's own pages (or an allowed origin): inside
// the Launcher the session cookie is SameSite=None, so any site could otherwise send it
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp } from './helpers.ts';

let t: Awaited<ReturnType<typeof startApp>>;
before(async () => (t = await startApp({ ALLOWED_ORIGINS: 'https://lock.example.com' })));
after(() => t.close());

const post = (cookie: string, headers: Record<string, string>) =>
    t.api(cookie, '/items', { method: 'POST', body: JSON.stringify({ title: 'x' }), headers });

test('a write from another site is refused', async () => {
    const { cookie } = await t.signIn('admin');
    const refused: Record<string, string>[] = [
        { origin: 'https://evil.example.com' },
        { origin: 'null' },
        { origin: `${t.base}.evil.example.com` },
        { 'sec-fetch-site': 'cross-site' },
        { 'sec-fetch-site': 'same-site' },
        { 'sec-fetch-site': 'cross-site', origin: t.base },
    ];
    for (const h of refused) assert.equal((await post(cookie, h)).status, 403, JSON.stringify(h));
    // Sign-out too: it is a write
    assert.equal(
        (
            await fetch(`${t.base}/api/logout`, {
                method: 'POST',
                headers: { cookie, origin: 'https://evil.example.com' },
            })
        ).status,
        403
    );
});

test('the app itself, an allowed origin and cookie-less writes pass', async () => {
    const { cookie } = await t.signIn('admin');
    assert.equal((await post(cookie, { origin: t.base })).status, 200);
    assert.equal((await post(cookie, { 'sec-fetch-site': 'same-origin' })).status, 200);
    // Behind a proxy that rewrites Host, the browser's Sec-Fetch-Site still says it is the app
    assert.equal(
        (await post(cookie, { 'sec-fetch-site': 'same-origin', origin: 'https://app.example.com' })).status,
        200
    );
    assert.equal((await post(cookie, { origin: 'https://lock.example.com' })).status, 200);
    // No Origin, no Sec-Fetch-Site: not a browser's cross-site request
    assert.equal((await post(cookie, {})).status, 200);
    // Without a cookie there is no session to borrow: the route's own check answers
    assert.equal((await post('', { origin: 'https://evil.example.com' })).status, 401);
    // Reads are never refused
    assert.equal((await t.api(cookie, '/items', { headers: { origin: 'https://evil.example.com' } })).status, 200);
});
