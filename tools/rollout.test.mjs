import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
    checkFor,
    kitUrl,
    kitVersionsOf,
    managerOf,
    normalizeVersion,
    parseApps,
    parseArgs,
    rewriteKitUrl,
    selectApps,
    setVersion,
} from './rollout.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const pkg = `{
    "name": "web",
    "dependencies": {
        "@beedywool/kit": "${kitUrl('0.1.8')}",
        "vue": "^3.5.0"
    },
    "overrides": {
        "@beedywool/kit": "${kitUrl('0.1.7')}"
    }
}
`;

test('rewriteKitUrl points every kit URL at the version and leaves the rest byte for byte', () => {
    const r = rewriteKitUrl(pkg, '0.2.1');
    assert.equal(r.count, 2);
    assert.deepEqual(r.from, ['0.1.8', '0.1.7']);
    assert.equal(r.text, pkg.replace(kitUrl('0.1.8'), kitUrl('0.2.1')).replace(kitUrl('0.1.7'), kitUrl('0.2.1')));
    assert.deepEqual(kitVersionsOf(r.text), ['0.2.1', '0.2.1']);
    assert.match(r.text, /"vue": "\^3\.5\.0"/);
});

test('rewriteKitUrl ignores other tarballs and other repos', () => {
    const other = '{ "x": "https://github.com/someone/kit/releases/download/v1.0.0/beedywool-kit-1.0.0.tgz" }';
    assert.deepEqual(rewriteKitUrl(other, '0.2.1'), { text: other, from: [], count: 0 });
    const fork = '{ "x": "https://github.com/me/kit/releases/download/v0.1.0/beedywool-kit-0.1.0.tgz" }';
    assert.equal(rewriteKitUrl(fork, '0.2.0', 'me/kit').text, `{ "x": "${kitUrl('0.2.0', 'me/kit')}" }`);
});

test('normalizeVersion takes a tag or a version', () => {
    assert.equal(normalizeVersion('v0.2.1'), '0.2.1');
    assert.equal(normalizeVersion('0.3.0-rc.1'), '0.3.0-rc.1');
    assert.throws(() => normalizeVersion('latest'));
});

const apps = (list) => JSON.stringify({ apps: list });
const app = (name, extra = {}) => ({
    name,
    path: `../${name}`,
    repo: `o/${name}`,
    branch: 'main',
    packages: ['.', 'web'],
    checks: [{ dir: 'web', run: 'npm test' }],
    ...extra,
});

test('parseApps resolves paths and keeps the checks', () => {
    const cfg = parseApps(
        apps([app('a'), app('b', { panel: { ...app('p'), pin: 'web/panel.pin', build: 'x {tag}' } })]),
        '/k/kit'
    );
    assert.equal(cfg.kitRepo, 'beedywool-vibecoded/kit');
    assert.equal(cfg.memoryMax, '3G');
    assert.equal(cfg.apps[0].path, '/k/a');
    assert.deepEqual(cfg.apps[0].checks, [{ dir: 'web', run: 'npm test' }]);
    assert.equal(cfg.apps[1].panel.path, '/k/p');
});

test('parseApps refuses missing fields, repeated names and empty packages', () => {
    assert.throws(() => parseApps(apps([{ ...app('a'), branch: '' }]), '/k'), /"branch" is required/);
    assert.throws(() => parseApps(apps([app('a'), app('a')]), '/k'), /name used twice/);
    assert.throws(() => parseApps(apps([app('a', { packages: [] })]), '/k'), /"packages"/);
    assert.throws(() => parseApps(apps([app('a', { checks: [{ dir: 'web' }] })]), '/k'), /check 1/);
    assert.throws(() => parseApps('{}', '/k'), /"apps" must be a list/);
});

test('the real apps.json parses: 20 apps, roundbar on master, the panel on vps-admin-client', () => {
    const cfg = parseApps(readFileSync(join(root, 'tools', 'apps.json'), 'utf8'), root);
    assert.equal(cfg.apps.length, 20);
    assert.equal(cfg.apps.find((a) => a.name === 'roundbar').branch, 'master');
    assert.equal(
        cfg.apps
            .filter((a) => a.panel)
            .map((a) => a.name)
            .join(),
        'vps-admin-client'
    );
    for (const a of cfg.apps) assert.ok(a.checks.length, `${a.name} has checks`);
});

test('parseArgs and selectApps', () => {
    const o = parseArgs(['v0.2.1', '--only', 'a,b', '--skip=b', '--dry-run', '--no-push', '--panel']);
    assert.deepEqual(o, { version: '0.2.1', only: ['a', 'b'], skip: ['b'], dryRun: true, push: false, panel: true });
    assert.throws(() => parseArgs(['--force']), /Unknown argument/);
    const list = [{ name: 'a' }, { name: 'b' }, { name: 'c' }];
    assert.deepEqual(
        selectApps(list, o).map((a) => a.name),
        ['a']
    );
    assert.deepEqual(
        selectApps(list, { only: null, skip: ['c'] }).map((a) => a.name),
        ['a', 'b']
    );
    assert.throws(() => selectApps(list, { only: ['zz'], skip: [] }), /No app named zz/);
});

test('managerOf: Bun once a folder has a bun.lock, npm until then', () => {
    assert.deepEqual(managerOf(true), { name: 'bun', install: 'bun install', lockfile: 'bun.lock' });
    assert.equal(managerOf(false).name, 'npm');
    assert.equal(managerOf(false).lockfile, 'package-lock.json');
});

test('checkFor runs the package scripts with Bun in a Bun folder, and leaves npm folders alone', () => {
    assert.equal(checkFor('npm run build', 'bun'), 'bun run build');
    assert.equal(checkFor('npm test', 'bun'), 'bun run test');
    assert.equal(checkFor('npm run format:check', 'bun'), 'bun run format:check');
    assert.equal(checkFor('npm test', 'npm'), 'npm test');
    assert.equal(checkFor('go test ./...', 'bun'), 'go test ./...');
    assert.equal(checkFor('npm testing', 'bun'), 'npm testing');
});

test('setVersion changes the version line and nothing else', () => {
    const text = '{\n    "name": "web",\n    "version": "0.4.1",\n    "dependencies": { "x": "1.0.0" }\n}\n';
    assert.equal(setVersion(text, '0.4.2'), text.replace('0.4.1', '0.4.2'));
    assert.throws(() => setVersion('{}', '1.0.0'), /no "version"/);
});
