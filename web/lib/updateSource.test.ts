import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { compareVersions, githubReleaseUpdater } from './updateSource.ts';

const answer = (status: number, body: unknown = {}) =>
    (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

describe('compareVersions', () => {
    it('orders by number, not text', () => {
        assert.ok(compareVersions('1.2.10', '1.2.9') > 0);
        assert.ok(compareVersions('v0.9.0', '0.10.0') < 0);
        assert.equal(compareVersions('v1.0', '1.0.0'), 0);
    });
    it('puts a pre-release before its release', () => {
        assert.ok(compareVersions('1.3.0-beta', '1.3.0') < 0);
        assert.ok(compareVersions('1.3.0', '1.3.0-rc.1') > 0);
    });
});

describe('githubReleaseUpdater', () => {
    const repo = 'someone/app';
    it('finds a newer release and its apk', async () => {
        const u = githubReleaseUpdater({
            repo,
            current: '0.1.0',
            fetch: answer(200, {
                tag_name: 'v0.2.0',
                html_url: 'https://github.com/someone/app/releases/tag/v0.2.0',
                assets: [
                    { name: 'notes.txt', browser_download_url: 'https://x/notes.txt' },
                    { name: 'app-0.2.0.apk', browser_download_url: 'https://x/app-0.2.0.apk' },
                ],
            }),
        });
        assert.deepEqual(await u.check(), {
            state: 'available',
            version: '0.2.0',
            asset: 'https://x/app-0.2.0.apk',
            page: 'https://github.com/someone/app/releases/tag/v0.2.0',
        });
    });
    it('says latest when the release is not newer', async () => {
        const u = githubReleaseUpdater({ repo, current: '0.2.0', fetch: answer(200, { tag_name: 'v0.2.0' }) });
        assert.deepEqual(await u.check(), { state: 'latest' });
    });
    it('says unreachable for a private repository (404) or no network', async () => {
        const page = 'https://github.com/someone/app/releases/latest';
        const priv = githubReleaseUpdater({ repo, current: '0.1.0', fetch: answer(404) });
        assert.deepEqual(await priv.check(), { state: 'unreachable', page });
        const off = githubReleaseUpdater({
            repo,
            current: '0.1.0',
            fetch: (async () => {
                throw new TypeError('offline');
            }) as unknown as typeof fetch,
        });
        assert.deepEqual(await off.check(), { state: 'unreachable', page });
    });
    it('installs through the native side, or opens the page without one', async () => {
        const seen: string[] = [];
        const found = { state: 'available', version: '0.2.0', asset: 'https://x/a.apk', page: 'https://p' } as const;
        await githubReleaseUpdater({
            repo,
            current: '0.1.0',
            install: async (url, v) => void seen.push(`install ${url} ${v}`),
        }).install(found);
        await githubReleaseUpdater({ repo, current: '0.1.0', open: (url) => void seen.push(`open ${url}`) }).install(
            found
        );
        assert.deepEqual(seen, ['install https://x/a.apk 0.2.0', 'open https://p']);
    });
});
