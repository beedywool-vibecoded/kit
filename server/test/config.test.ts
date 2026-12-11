// What an app sets without editing the kit: its permissions and outside sources (headers), its
// words (messages), its prefixed variables (envPrefix).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { contentSecurityPolicy, permissionsPolicy } from '../src/http/headers.ts';

test('permissions: closed by default, the app’s own shared with the Launcher', () => {
    assert.equal(permissionsPolicy({}, ''), 'geolocation=(), camera=(), microphone=()');
    assert.equal(
        permissionsPolicy({ microphone: true, bluetooth: true }, 'https://launcher.example.com'),
        'geolocation=(), camera=(), microphone=(self "https://launcher.example.com"), bluetooth=(self "https://launcher.example.com")'
    );
});

test('CSP: the app adds sources per directive, frames stay the Launcher’s only', () => {
    const csp = contentSecurityPolicy(
        { connect: ['https://tiles.openfreemap.org'], media: ['blob:'], worker: ['blob:'], child: ['blob:'] },
        ''
    );
    assert.match(csp, /connect-src 'self' https:\/\/tiles\.openfreemap\.org;/);
    assert.match(csp, /media-src 'self' blob:;/);
    assert.match(csp, /worker-src 'self' blob:;/);
    assert.match(csp, /child-src blob:;/);
    assert.match(csp, /frame-ancestors 'none'/);
    assert.doesNotMatch(contentSecurityPolicy({}, ''), /media-src|script-src|child-src/);
});

test('messages and prefixed variables', async () => {
    const { defineApp, env, msg } = await import('../src/config.ts');
    defineApp({
        appId: 'lock',
        appName: 'Lock',
        envPrefix: 'LOCK_',
        messages: { 'auth.required': 'Connexion requise.' },
        translate: (key) => (key === 'auth.adminsOnly' ? 'Admins seulement.' : undefined),
    });
    assert.equal(msg('auth.required'), 'Connexion requise.');
    assert.equal(msg('auth.adminsOnly'), 'Admins seulement.');
    assert.equal(msg('auth.noAccess', { who: 'a@b.c' }), 'No access for a@b.c.');
    // The old prefixed name works alone; the plain name wins once it is set
    delete process.env.SSO_ISSUER;
    process.env.LOCK_SSO_ISSUER = 'https://lock.example.com';
    assert.equal(env('SSO_ISSUER'), 'https://lock.example.com');
    process.env.SSO_ISSUER = 'https://plain.example.com';
    assert.equal(env('SSO_ISSUER'), 'https://plain.example.com');
    // Compose passes "" for a variable left out of .env: the default must still apply
    process.env.SSO_ISSUER = '';
    assert.equal(env('SSO_ISSUER'), 'https://lock.example.com');
    process.env.LOCK_SSO_ISSUER = '';
    assert.equal(env('SSO_ISSUER'), undefined);
    delete process.env.SSO_ISSUER;
    delete process.env.LOCK_SSO_ISSUER;
    assert.throws(() => defineApp({ appId: 'Bad Id', appName: 'x' }), /appId/);
});
