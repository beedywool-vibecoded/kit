// AUTH=none on a development server: /auth/dev/as acts as a made-up account in this browser, to try
// sharing with two people; never once NODE_ENV=production.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp } from './helpers.ts';

let t: Awaited<ReturnType<typeof startApp>>;
before(async () => (t = await startApp({ AUTH: 'none' })));
after(() => t.close());

test('acting as another account, and back', async () => {
    const r = await fetch(`${t.base}/auth/dev/as?user=ben&next=/settings`, { redirect: 'manual' });
    assert.equal(r.headers.get('location'), '/settings');
    const cookie = (r.headers.get('set-cookie') ?? '').split(';')[0]!;
    const s = await (await t.api(cookie, '/session')).json();
    assert.deepEqual([s.user.sub, s.user.email, s.user.admin], ['dev-ben', 'ben@dev.test', false]);
    assert.equal((await fetch(`${t.base}/auth/dev/as?user=Not%20OK`)).status, 400);
    const back = await fetch(`${t.base}/auth/dev/as?user=`, { redirect: 'manual' });
    assert.match(back.headers.get('set-cookie') ?? '', /Max-Age=0/);
});

test('never in production', async () => {
    const keep = process.env.NODE_TEST_CONTEXT;
    delete process.env.NODE_TEST_CONTEXT;
    process.env.NODE_ENV = 'production';
    try {
        assert.equal((await fetch(`${t.base}/auth/dev/as?user=ben`, { redirect: 'manual' })).status, 404);
    } finally {
        delete process.env.NODE_ENV;
        if (keep !== undefined) process.env.NODE_TEST_CONTEXT = keep;
    }
});
