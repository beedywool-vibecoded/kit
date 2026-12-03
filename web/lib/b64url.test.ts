// Run with: node --test web/src/lib/b64url.test.ts
/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { b64urlToBytes, bytesToB64url } from './b64url.ts';

test('base64url round trip of a 65-byte VAPID public key', () => {
    const key = new Uint8Array(65).map((_, i) => (i * 37 + 4) & 0xff);
    const s = bytesToB64url(key);
    assert.equal(s, Buffer.from(key).toString('base64url'));
    assert.ok(!/[+/=]/.test(s));
    assert.deepEqual([...b64urlToBytes(s)], [...key]);
    assert.deepEqual([...b64urlToBytes(Buffer.from(key).toString('base64url'))], [...key]);
    // ArrayBuffer input (PushSubscription.options.applicationServerKey)
    assert.equal(bytesToB64url(key.buffer), s);
});

test('base64url decodes keys of any padding length', () => {
    for (const n of [1, 2, 3, 16, 32]) {
        const b = new Uint8Array(n).fill(0xfb);
        assert.deepEqual([...b64urlToBytes(Buffer.from(b).toString('base64url'))], [...b]);
    }
});
