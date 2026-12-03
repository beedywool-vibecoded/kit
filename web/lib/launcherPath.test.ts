// Run with: node --test web/src/lib/launcherPath.test.ts  (Node 24 strips the TS types)
/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shareablePath } from './launcherPath.ts';

test('ordinary pages are sent as they are', () => {
    for (const p of ['/', '/albums', '/photos', '/settings?tab=account', '/items/42#notes', '/?view=grid&sort=new'])
        assert.equal(shareablePath(p), p, p);
});

test('pages holding a one-time secret are never sent', () => {
    for (const p of [
        '/join/abc123',
        '/s/Zx9-token',
        '/invite/tok',
        '/k/tok',
        '/v/tok',
        '/share/tok',
        '/auth/callback?code=1&state=2',
        '/sessions/invite/12',
    ])
        assert.equal(shareablePath(p), null, p);
});

test('secret query parameters and fragments are dropped, the rest kept', () => {
    assert.equal(shareablePath('/settings?code=abc&state=xyz'), '/settings');
    assert.equal(shareablePath('/settings?tab=drive&code=abc'), '/settings?tab=drive');
    assert.equal(shareablePath('/?token=t&view=list'), '/?view=list');
    assert.equal(shareablePath('/done#access_token=abc&x=1'), '/done');
    assert.equal(shareablePath('/notes#section-2'), '/notes#section-2');
});

test('anything not a local path is refused', () => {
    for (const p of ['', 'albums', '//evil.example.com/', 'https://evil.example.com/', '/' + 'a'.repeat(1000)])
        assert.equal(shareablePath(p), null, p);
});

test('names that only start like a secret page are kept', () => {
    assert.equal(shareablePath('/joined'), '/joined');
    assert.equal(shareablePath('/shared'), '/shared');
    assert.equal(shareablePath('/settings/keys'), '/settings/keys');
});
