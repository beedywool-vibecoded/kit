import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { appVersion, FALLBACK_VERSION, kitVersion } from './version.ts';
// Plain JavaScript, typed by vite.d.ts
import { kitPlugin, versionDefines } from '../vite.js';

const KIT = (JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as { version: string })
    .version;
const g = globalThis as { __KIT_APP_VERSION__?: string; __KIT_VERSION__?: string };

describe('version injection', () => {
    afterEach(() => {
        delete g.__KIT_APP_VERSION__;
        delete g.__KIT_VERSION__;
    });
    it('falls back outside a build (tests, tools)', () => {
        assert.equal(appVersion(), FALLBACK_VERSION);
        assert.equal(kitVersion(), FALLBACK_VERSION);
    });
    it('reads the constants the plugin defines', () => {
        g.__KIT_APP_VERSION__ = '1.4.2';
        g.__KIT_VERSION__ = '0.3.0';
        assert.equal(appVersion(), '1.4.2');
        assert.equal(kitVersion(), '0.3.0');
    });
    it('the plugin defines the app’s package.json version and the kit’s', () => {
        const root = mkdtempSync(join(tmpdir(), 'kit-version-'));
        writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'x-web', version: '2.5.0' }));
        const d = versionDefines(root) as Record<string, string>;
        assert.equal(JSON.parse(d.__KIT_APP_VERSION__!), '2.5.0');
        assert.equal(JSON.parse(d.__KIT_VERSION__!), KIT);
        const config = (kitPlugin().config as (c: { root: string }) => { define: Record<string, string> })({ root });
        assert.deepEqual(config.define, d);
    });
    it('another package.json, and none at all', () => {
        const root = mkdtempSync(join(tmpdir(), 'kit-version-'));
        writeFileSync(join(root, 'app.json'), JSON.stringify({ version: '9.0.1' }));
        assert.equal(JSON.parse(versionDefines(root, { appPackage: 'app.json' }).__KIT_APP_VERSION__!), '9.0.1');
        assert.equal(JSON.parse(versionDefines(root).__KIT_APP_VERSION__!), '');
    });
});
