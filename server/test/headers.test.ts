// With LAUNCHER_ORIGIN the launcher may frame the app and share its permissions; nothing else may
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp } from './helpers.ts';

let t: Awaited<ReturnType<typeof startApp>>;
before(async () => (t = await startApp({ LAUNCHER_ORIGIN: 'https://launcher.example.com/some/path' })));
after(() => t.close());

test('the launcher, and only it, may frame the app', async () => {
    const r = await fetch(`${t.base}/healthz`);
    assert.equal(r.headers.get('x-frame-options'), null);
    assert.match(r.headers.get('content-security-policy')!, /frame-ancestors 'self' https:\/\/launcher\.example\.com;/);
    assert.match(
        r.headers.get('permissions-policy')!,
        /publickey-credentials-get=\(self "https:\/\/launcher\.example\.com"\)/
    );
});
