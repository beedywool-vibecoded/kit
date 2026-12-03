// The example resource: input checks, and each account only ever sees its own items
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp } from './helpers.ts';

let t: Awaited<ReturnType<typeof startApp>>;
before(async () => (t = await startApp({ ADMINS: 'admin@example.com,friend@example.com' })));
after(() => t.close());

test('add, rename, tick and remove items', async () => {
    const { cookie } = await t.signIn('admin');
    assert.equal(
        (await t.api(cookie, '/items', { method: 'POST', body: JSON.stringify({ title: '   ' }) })).status,
        400
    );
    let r = await (
        await t.api(cookie, '/items', { method: 'POST', body: JSON.stringify({ title: 'Buy milk' }) })
    ).json();
    const id = r.items[0].id;
    r = await (
        await t.api(cookie, `/items/${id}`, {
            method: 'PATCH',
            body: JSON.stringify({ done: true, title: 'Buy oat milk' }),
        })
    ).json();
    assert.deepEqual([r.items[0].title, r.items[0].done], ['Buy oat milk', true]);
    r = await (await t.api(cookie, `/items/${id}`, { method: 'DELETE' })).json();
    assert.equal(r.items.length, 0);
});

test("one account can't see or change another's items", async () => {
    const a = await t.signIn('admin');
    const b = await t.signIn('friend');
    const r = await (
        await t.api(a.cookie, '/items', { method: 'POST', body: JSON.stringify({ title: 'Private' }) })
    ).json();
    assert.equal((await (await t.api(b.cookie, '/items')).json()).items.length, 0);
    assert.equal(
        (await t.api(b.cookie, `/items/${r.items[0].id}`, { method: 'PATCH', body: JSON.stringify({ done: true }) }))
            .status,
        404
    );
    await t.api(b.cookie, `/items/${r.items[0].id}`, { method: 'DELETE' });
    assert.equal((await (await t.api(a.cookie, '/items')).json()).items.length, 1);
});
