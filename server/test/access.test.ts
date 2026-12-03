// BlackLight sign-in (fake SSO), the allowlist, admin pages, sign-out
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp } from './helpers.ts';

let t: Awaited<ReturnType<typeof startApp>>;
before(async () => (t = await startApp()));
after(() => t.close());

test('an admin from ADMINS signs in and lands where they were going', async () => {
    const { cookie, landed } = await t.signIn('admin', '/settings');
    assert.equal(landed, '/settings');
    const s = await (await t.api(cookie, '/session')).json();
    assert.equal(s.loggedIn, true);
    assert.equal(s.user.admin, true);
    assert.equal(s.sso, true);
    assert.equal(s.noAuth, false);
});

test('the allowlist: refused, let in once added, out again when removed', async () => {
    assert.match((await t.signIn('friend')).landed, /denied=friend%40example\.com/);
    const admin = await t.signIn('admin');
    assert.equal(
        (
            await t.api(admin.cookie, '/admin/allowlist', {
                method: 'POST',
                body: JSON.stringify({ entry: 'not-an-email' }),
            })
        ).status,
        400
    );
    assert.equal(
        (
            await t.api(admin.cookie, '/admin/allowlist', {
                method: 'POST',
                body: JSON.stringify({ entry: 'Friend@Example.com' }),
            })
        ).status,
        200
    );
    const friend = await t.signIn('friend');
    assert.equal(friend.landed, '/');
    assert.equal((await t.api(friend.cookie, '/admin/users')).status, 403);
    assert.equal((await t.api(admin.cookie, '/admin/allowlist/friend@example.com', { method: 'DELETE' })).status, 200);
    // Removed: the open session stops working at once
    assert.equal((await t.api(friend.cookie, '/items')).status, 401);
});

test('an unverified e-mail never gets in, a forged next stays local', async () => {
    assert.match((await t.signIn('unverified')).landed, /denied=/);
    assert.equal((await t.signIn('admin', '//evil.example.com')).landed, '/');
});

test('sign-out ends the app session only, never the BlackLight account', async () => {
    const { cookie } = await t.signIn('admin');
    const r = await (await t.api(cookie, '/logout', { method: 'POST' })).json();
    assert.equal(r.ok, true);
    assert.equal(r.redirect, null);
    assert.equal((await t.api(cookie, '/items')).status, 401);
});

test('inside the Launcher: the popup hands over a one-time code, traded for a partitioned cookie', async () => {
    const start = await fetch(`${t.base}/auth/login?popup=1`, { redirect: 'manual' });
    const authorize = new URL(start.headers.get('location')!);
    authorize.searchParams.set('as', 'admin');
    const back = await fetch(authorize, { redirect: 'manual' });
    const page = await fetch(back.headers.get('location')!, { redirect: 'manual' });
    assert.equal(page.status, 200);
    // The first-party cookie too, for a same-site Launcher whose popup has no opener (Android)
    assert.match(page.headers.get('set-cookie') ?? '', /SameSite=Lax/);
    const html = await page.text();
    const code = /"code":"([\w-]+)"/.exec(html)?.[1];
    assert.ok(code);
    assert.match(page.headers.get('content-security-policy') ?? '', /script-src 'nonce-/);

    const ex = await fetch(`${t.base}/auth/exchange`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code }),
    });
    assert.equal(ex.status, 200);
    const set = ex.headers.get('set-cookie') ?? '';
    assert.match(set, /SameSite=None; Secure; Partitioned/);
    const s = await (await t.api(set.split(';')[0]!, '/session')).json();
    assert.equal(s.loggedIn, true);
    // One use only
    const again = await fetch(`${t.base}/auth/exchange`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code }),
    });
    assert.equal(again.status, 400);
});

test('inside the Launcher: a refused account is told in the popup', async () => {
    const start = await fetch(`${t.base}/auth/login?popup=1`, { redirect: 'manual' });
    const authorize = new URL(start.headers.get('location')!);
    authorize.searchParams.set('as', 'unverified');
    const back = await fetch(authorize, { redirect: 'manual' });
    const html = await (await fetch(back.headers.get('location')!, { redirect: 'manual' })).text();
    assert.match(html, /"type":"login-error"/);
});

test('signing out clears the direct and the framed cookie', async () => {
    const { cookie } = await t.signIn('admin');
    const r = await t.api(cookie, '/logout', { method: 'POST' });
    const set = r.headers.getSetCookie().join('\n');
    assert.match(set, /SameSite=Lax; Max-Age=0/);
    assert.match(set, /SameSite=None; Secure; Partitioned; Max-Age=0/);
});
