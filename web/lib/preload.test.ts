import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createPreloader, preloadBudget, type ConnectionLike, type ImgLike, type PreloadEnv } from './preload.ts';

/** A fake Image: records what was asked, loads when the test says so. */
class FakeImg implements ImgLike {
    static all: FakeImg[] = [];
    src = '';
    decoding = '';
    fetchPriority = '';
    decoded = 0;
    onload: (() => unknown) | null = null;
    onerror: (() => unknown) | null = null;
    constructor() {
        FakeImg.all.push(this);
    }
    decode() {
        this.decoded++;
        return Promise.resolve();
    }
}

function rig(conn?: ConnectionLike, online = true) {
    FakeImg.all = [];
    const env: PreloadEnv = {
        makeImage: () => new FakeImg() as unknown as ImgLike,
        online: () => online,
        connection: () => conn,
    };
    return env;
}
const img = (url: string) => FakeImg.all.find((i) => i.src === url);
const load = (url: string) => (img(url)!.onload as () => void)();
const flush = () => new Promise((r) => setTimeout(r, 0));

describe('preload', () => {
    it('fetches two at a time, nearest first, at low priority', () => {
        const p = createPreloader({ env: rig() });
        p.want(['a', 'b', 'c', 'd']);
        assert.deepEqual(p.inFlight, ['a', 'b']);
        assert.equal(img('a')!.fetchPriority, 'low');
        assert.equal(img('a')!.decoding, 'async');
        load('a');
        assert.deepEqual(p.inFlight, ['b', 'c']);
        load('b');
        load('c');
        assert.deepEqual(p.inFlight, ['d']);
        assert.ok(p.isWarm('a') && p.isWarm('c'));
    });

    it('skips what is warm already, and empty or repeated addresses', () => {
        const p = createPreloader({ env: rig() });
        p.want(['a']);
        load('a');
        p.want(['a', null, '', 'b', 'b']);
        assert.deepEqual(p.inFlight, ['b']);
        assert.equal(FakeImg.all.length, 2);
    });

    it('keeps only the last few (LRU), a wanted one counting as used', () => {
        const p = createPreloader({ env: rig(), keep: 2 });
        p.want(['a']);
        load('a');
        p.want(['b']);
        load('b');
        // a used again: b becomes the oldest
        p.want(['a']);
        p.want(['c']);
        load('c');
        assert.ok(p.isWarm('a'));
        assert.ok(!p.isWarm('b'));
        assert.ok(p.isWarm('c'));
    });

    it('drops what is no longer wanted: the request aborted, never counted as warm', () => {
        const p = createPreloader({ env: rig() });
        p.want(['a', 'b', 'c']);
        const a = img('a')!;
        p.want(['c', 'd']);
        assert.equal(a.src, '');
        assert.equal(a.onload, null);
        assert.deepEqual(p.inFlight.sort(), ['c', 'd']);
        p.clear();
        assert.deepEqual(p.inFlight, []);
        assert.ok(!p.isWarm('a'));
    });

    it('Save-Data, offline: nothing; 2G: one', () => {
        assert.equal(preloadBudget(3, true, { saveData: true }), 0);
        assert.equal(preloadBudget(3, false, undefined), 0);
        assert.equal(preloadBudget(3, true, { effectiveType: '2g' }), 1);
        assert.equal(preloadBudget(3, true, { effectiveType: 'slow-2g' }), 1);
        assert.equal(preloadBudget(3, true, { effectiveType: '4g' }), 3);
        assert.equal(preloadBudget(3, true, undefined), 3);

        let p = createPreloader({ env: rig({ saveData: true }) });
        p.want(['a', 'b']);
        assert.deepEqual(p.inFlight, []);
        p = createPreloader({ env: rig({ effectiveType: '2g' }) });
        p.want(['a', 'b']);
        assert.deepEqual(p.inFlight, ['a']);
        // Offline, a picture on the device still decodes
        p = createPreloader({ env: rig(undefined, false) });
        p.want(['https://x/a', 'blob:x/1']);
        assert.deepEqual(p.inFlight, ['blob:x/1']);
    });

    it('ready: fetches at high priority first, decodes, and is never cancelled by a move', async () => {
        const p = createPreloader({ env: rig() });
        const r = p.ready('a');
        assert.equal(img('a')!.fetchPriority, 'high');
        p.want(['b', 'c']);
        // The picture on screen alone first, then the ones ahead
        assert.deepEqual(p.inFlight, ['a']);
        load('a');
        assert.deepEqual(p.inFlight, ['b', 'c']);
        assert.equal(await r, true);
        assert.equal(img('a')!.decoded, 1);
    });

    it('ready: joins a preload under way, and answers false on an error', async () => {
        const p = createPreloader({ env: rig() });
        p.want(['a', 'b']);
        const r = p.ready('a');
        p.want(['c']);
        assert.ok(p.inFlight.includes('a'));
        assert.ok(!p.inFlight.includes('b'));
        load('a');
        assert.equal(await r, true);
        assert.equal(FakeImg.all.filter((i) => i.src === 'a').length, 1);
        const bad = p.ready('x');
        (img('x')!.onerror as () => void)();
        assert.equal(await bad, false);
        // Cleared while waiting: settles instead of hanging
        const left = p.ready('y');
        p.clear();
        await flush();
        assert.equal(await left, false);
    });
});
