// Run with: node --test web/src/lib/pin.test.ts  (Node 24 strips the TS types)
/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { afterFailure, hashPin, NO_LOCKOUT, validPin, verifyPin, waitLeft } from './pin.ts';

test('PIN format: 4 to 8 digits only', () => {
    for (const ok of ['1234', '00000000', '987654']) assert.ok(validPin(ok), ok);
    for (const bad of ['123', '123456789', '12a4', ' 1234', '']) assert.ok(!validPin(bad), bad);
});

test('PIN hash: salted PBKDF2, verifies the right PIN only', async () => {
    const a = await hashPin('2580', 1000);
    const b = await hashPin('2580', 1000);
    assert.notEqual(a.salt, b.salt);
    assert.notEqual(a.hash, b.hash);
    assert.equal(atob(a.hash).length, 32);
    assert.ok(!a.hash.includes('2580'));
    assert.equal(await verifyPin('2580', a), true);
    assert.equal(await verifyPin('2581', a), false);
    assert.equal(await verifyPin('25800', a), false);
    assert.equal(await verifyPin('abc', a), false);
    await assert.rejects(hashPin('12'));
});

test('wrong PINs: a 30 s wait after 5, doubling after each further 5', () => {
    let l = NO_LOCKOUT;
    const now = 1_000_000;
    for (let i = 0; i < 4; i++) l = afterFailure(l, now);
    assert.equal(waitLeft(l, now), 0);
    l = afterFailure(l, now);
    assert.equal(l.fails, 5);
    assert.equal(waitLeft(l, now), 30_000);
    assert.equal(waitLeft(l, now + 30_000), 0);
    for (let i = 0; i < 4; i++) l = afterFailure(l, now + 40_000);
    assert.equal(waitLeft(l, now + 40_000), 0);
    l = afterFailure(l, now + 40_000);
    assert.equal(waitLeft(l, now + 40_000), 60_000);
    for (let i = 0; i < 5; i++) l = afterFailure(l, now + 200_000);
    assert.equal(waitLeft(l, now + 200_000), 120_000);
});
