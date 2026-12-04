// The sign-in hooks an app passes to createServer({ auth }): an invite link lets its holder in (and
// an address an admin removed stays out), a guest gets in to what was shared and lands there, the
// app's name for an account, and the app told of sign-ins, sign-outs and access changes.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp as start, USERS } from '../src/testing/index.ts';

const users = {
    ...USERS,
    ben: { sub: 'sub-ben-0004', email: 'ben@example.com', email_verified: true, name: 'Ben' },
    cara: { sub: 'sub-cara-0005', email: 'cara@example.com', email_verified: true, name: 'Cara' },
};
let t: Awaited<ReturnType<typeof start<typeof users>>>;
let hooks: typeof import('./app/hooks.ts');
before(async () => {
    t = await start({ entry: new URL('./app/hooks.ts', import.meta.url), users });
    hooks = await import('./app/hooks.ts');
});
after(() => t.close());

test('an invite link lets its holder in; an address an admin removed stays out', async () => {
    assert.match((await t.signIn('ben')).landed, /denied=ben%40example\.com/);
    const ben = await t.signIn('ben', '/join/ok');
    assert.equal(ben.landed, '/join/ok');
    assert.deepEqual(await (await t.api(ben.cookie, '/whoami')).json(), { name: 'BEN', guest: false });
    assert.ok(hooks.seen.signIns.includes('sub-ben-0004'));

    const admin = await t.signIn('admin');
    await t.api(admin.cookie, '/admin/allowlist/ben@example.com', { method: 'DELETE' });
    assert.deepEqual(hooks.seen.access.at(-1), ['ben@example.com', false]);
    assert.equal((await t.api(ben.cookie, '/whoami')).status, 401);
    // Removed by an admin: the invite link can't bring the address back
    assert.match((await t.signIn('ben', '/join/ok')).landed, /denied=/);
    // Let in again by an admin: the invite works again afterwards
    await t.api(admin.cookie, '/admin/allowlist', {
        method: 'POST',
        body: JSON.stringify({ entry: 'ben@example.com' }),
    });
    assert.deepEqual(hooks.seen.access.at(-1), ['ben@example.com', true]);
    assert.equal((await t.signIn('ben')).landed, '/');
});

test('a guest gets in to what was shared with them, and lands there', async () => {
    hooks.sharedWith.add('cara@example.com');
    const cara = await t.signIn('cara', '/settings');
    assert.equal(cara.landed, '/shared');
    assert.deepEqual(await (await t.api(cara.cookie, '/whoami')).json(), { name: 'CARA', guest: true });
    // Nothing shared any more: the session stops at the next request
    hooks.sharedWith.delete('cara@example.com');
    assert.equal((await t.api(cara.cookie, '/whoami')).status, 401);
});

test('sign-out tells the app', async () => {
    const { cookie } = await t.signIn('admin');
    const before = hooks.seen.logouts;
    await t.api(cookie, '/logout', { method: 'POST' });
    assert.equal(hooks.seen.logouts, before + 1);
});

test('early middleware runs before sign-in; /api/session carries the fields of the app', async () => {
    const { cookie } = await t.signIn('admin');
    const res = await t.api(cookie, '/session');
    assert.equal(res.headers.get('x-early'), '/api/session');
    const body = (await res.json()) as { loggedIn: boolean; shout: string | null };
    assert.equal(body.loggedIn, true);
    assert.equal(body.shout, 'ADMIN');
    const anon = (await (await fetch(`${t.base}/api/session`)).json()) as { shout: string | null };
    assert.equal(anon.shout, null);
});
