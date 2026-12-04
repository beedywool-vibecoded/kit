// VAPID keys from an app's old prefixed variables (Lock's LOCK_VAPID_*): read when the plain names are unset
import { test } from 'node:test';
import assert from 'node:assert/strict';
import webpush from 'web-push';

test('VAPID keys and subject through envPrefix', async () => {
    const { defineApp } = await import('../src/config.ts');
    defineApp({ appId: 'lock', appName: 'Lock', envPrefix: 'LOCK_' });
    const keys = webpush.generateVAPIDKeys();
    delete process.env.VAPID_PUBLIC_KEY;
    delete process.env.VAPID_PRIVATE_KEY;
    delete process.env.VAPID_SUBJECT;
    process.env.LOCK_VAPID_PUBLIC_KEY = keys.publicKey;
    process.env.LOCK_VAPID_PRIVATE_KEY = keys.privateKey;
    process.env.LOCK_VAPID_SUBJECT = 'mailto:lock@example.com';
    const { vapid } = await import('../src/notify/vapid.ts');
    assert.deepEqual(vapid(), { ...keys, subject: 'mailto:lock@example.com' });
});
