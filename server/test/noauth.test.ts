// AUTH=none: no sign-in, one local admin account; without it, no session means 401 everywhere
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp } from './helpers.ts';

let t: Awaited<ReturnType<typeof startApp>>;
before(async () => (t = await startApp({ AUTH: 'none' })));
after(() => t.close());

test('every request is the local account', async () => {
    const s = await (await t.api('', '/session')).json();
    assert.deepEqual([s.loggedIn, s.noAuth, s.user.sub, s.user.admin], [true, true, 'local', true]);
    assert.equal((await t.api('', '/items', { method: 'POST', body: JSON.stringify({ title: 'x' }) })).status, 200);
    const r = await fetch(`${t.base}/healthz`);
    assert.equal(r.headers.get('x-frame-options'), 'DENY');
    assert.match(r.headers.get('content-security-policy')!, /frame-ancestors 'none'/);
});
