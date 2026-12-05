// Personal API tokens: made with a session, shown once, kept hashed, let in only by scoped routes
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { startApp } from './helpers.ts';

let t: Awaited<ReturnType<typeof startApp>>;
let cookie = '';
before(async () => {
    t = await startApp();
    cookie = (await t.signIn('admin')).cookie;
});
after(() => t.close());

const bearer = (token: string, path: string, init: RequestInit = {}) =>
    fetch(`${t.base}/api${path}`, { ...init, headers: { authorization: `Bearer ${token}`, ...(init.headers ?? {}) } });

async function make(name: string, scopes: string[]) {
    const r = await t.api(cookie, '/tokens', { method: 'POST', body: JSON.stringify({ name, scopes }) });
    return { status: r.status, body: (await r.json()) as { token: string; item: { id: string; hint: string } } };
}

test('the scopes are listed, a token is made once and only its hash is kept', async () => {
    const list = await (await t.api(cookie, '/tokens')).json();
    assert.deepEqual(
        list.scopes.map((s: { id: string }) => s.id),
        ['items:read', 'items:write']
    );
    const { status, body } = await make('Beacon', ['items:read']);
    assert.equal(status, 200);
    assert.match(body.token, /^template_[\w-]{43}$/);
    assert.equal(body.item.hint, body.token.slice(0, 13));
    const again = await (await t.api(cookie, '/tokens')).json();
    assert.equal(again.tokens.length, 1);
    assert.equal(JSON.stringify(again).includes(body.token), false);
    const db = new DatabaseSync(join(process.env.DATA_DIR!, 'template.db'));
    const rows = db.prepare('SELECT * FROM api_tokens').all();
    assert.equal(JSON.stringify(rows).includes(body.token), false);
    db.close();
});

test('a token opens its scoped route, nothing else', async () => {
    const { body } = await make('Reader', ['items:read']);
    const ok = await bearer(body.token, '/items/summary');
    assert.equal(ok.status, 200);
    assert.equal(ok.headers.get('access-control-allow-origin'), '*');
    assert.deepEqual(await ok.json(), { sub: 'sub-admin-0001', token: true });
    // A session route: the token counts for nothing
    assert.equal((await bearer(body.token, '/items')).status, 401);
    // Tokens can't manage tokens
    assert.equal((await bearer(body.token, '/tokens')).status, 401);
    // The session still works on the scoped route
    assert.deepEqual(await (await t.api(cookie, '/items/summary')).json(), { sub: 'sub-admin-0001', token: false });
});

test('a wrong scope, a wrong token, an unknown scope at creation', async () => {
    const { body } = await make('Writer', ['items:write']);
    const r = await bearer(body.token, '/items/summary');
    assert.equal(r.status, 403);
    assert.equal((await r.json()).code, 'token_scope');
    assert.equal((await bearer('template_nope', '/items/summary')).status, 401);
    assert.equal((await make('Bad', ['items:delete'])).status, 400);
    assert.equal((await make('', ['items:read'])).status, 400);
});

test('preflight: only for requests that send Authorization, never with credentials', async () => {
    const r = await fetch(`${t.base}/api/items/summary`, {
        method: 'OPTIONS',
        headers: { origin: 'https://localhost', 'access-control-request-headers': 'authorization' },
    });
    assert.equal(r.status, 204);
    assert.equal(r.headers.get('access-control-allow-origin'), '*');
    assert.equal(r.headers.get('access-control-allow-credentials'), null);
});

test('revoked: the token stops working; rate limited per token', async () => {
    const { body } = await make('Busy', ['items:read']);
    for (let i = 0; i < 5; i++) assert.equal((await bearer(body.token, '/items/summary')).status, 200);
    assert.equal((await bearer(body.token, '/items/summary')).status, 429);
    const del = await t.api(cookie, `/tokens/${body.item.id}`, { method: 'DELETE' });
    assert.equal(del.status, 200);
    assert.equal((await bearer(body.token, '/items/summary')).status, 401);
    // Someone else's token can't be revoked
    const friend = await t.signIn('friend');
    assert.notEqual((await t.api(friend.cookie, `/tokens/${body.item.id}`, { method: 'DELETE' })).status, 200);
});
