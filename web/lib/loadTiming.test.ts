// Run with: node --test web/lib/loadTiming.test.ts
/// <reference types="node" />
import { test, mock, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createLoadTimer, SKELETON_DELAY, SKELETON_MIN, type LoadPhase } from './loadTiming.ts';

function clock(t: TestContext) {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 });
    return (ms: number) => t.mock.timers.tick(ms);
}
function timer(options: Parameters<typeof createLoadTimer>[0] = {}) {
    const seen: LoadPhase[] = [];
    const lt = createLoadTimer({ ...options, onChange: (p) => seen.push(p) });
    return { lt, seen };
}

test('the defaults are 300 ms before the skeleton and 500 ms on screen', () => {
    assert.equal(SKELETON_DELAY, 300);
    assert.equal(SKELETON_MIN, 500);
});

test('a load quicker than the delay goes straight to the content, no skeleton', (t) => {
    const tick = clock(t);
    const { lt, seen } = timer();
    assert.equal(lt.phase, 'wait');
    tick(150);
    lt.ready();
    assert.equal(lt.phase, 'content');
    tick(2000);
    assert.deepEqual(seen, ['content']);
});

test('a slower load shows the skeleton after the delay', (t) => {
    const tick = clock(t);
    const { lt } = timer();
    tick(299);
    assert.equal(lt.phase, 'wait');
    tick(1);
    assert.equal(lt.phase, 'skeleton');
});

test('the skeleton stays its minimum time even when the data comes just after it shows', (t) => {
    const tick = clock(t);
    const { lt, seen } = timer();
    tick(320); // the skeleton has been up 20 ms
    lt.ready();
    assert.equal(lt.phase, 'skeleton');
    tick(479);
    assert.equal(lt.phase, 'skeleton');
    tick(1); // 300 + 500
    assert.equal(lt.phase, 'content');
    assert.deepEqual(seen, ['skeleton', 'content']);
});

test('data that comes after the minimum shows at once', (t) => {
    const tick = clock(t);
    const { lt } = timer();
    tick(1500);
    assert.equal(lt.phase, 'skeleton');
    lt.ready();
    assert.equal(lt.phase, 'content');
});

test('data already here (local, cached, a saved copy) is content from the start, nothing changes', (t) => {
    const tick = clock(t);
    const { lt, seen } = timer({ ready: true });
    assert.equal(lt.phase, 'content');
    tick(2000);
    lt.ready();
    assert.deepEqual(seen, []);
});

test('a refetch once the content is shown never brings the skeleton back', (t) => {
    const tick = clock(t);
    const { lt, seen } = timer();
    tick(100);
    lt.ready();
    lt.unready(); // the list is being fetched again
    tick(5000);
    assert.equal(lt.phase, 'content');
    lt.ready();
    assert.deepEqual(seen, ['content']);
});

test('a load called off during the skeleton keeps the skeleton until the data really comes', (t) => {
    const tick = clock(t);
    const { lt } = timer();
    tick(400);
    lt.ready(); // would show at 800
    lt.unready();
    tick(1000);
    assert.equal(lt.phase, 'skeleton');
    lt.ready();
    assert.equal(lt.phase, 'content');
});

test('reset (another subject) waits again, then may show the skeleton again', (t) => {
    const tick = clock(t);
    const { lt, seen } = timer({ ready: true });
    lt.reset();
    assert.equal(lt.phase, 'wait');
    tick(300);
    assert.equal(lt.phase, 'skeleton');
    lt.ready();
    tick(500);
    assert.deepEqual(seen, ['wait', 'skeleton', 'content']);
});

test('delay 0 shows the skeleton at once; min and delay can be changed', (t) => {
    const tick = clock(t);
    const { lt } = timer({ delay: 0, min: 200 });
    assert.equal(lt.phase, 'skeleton');
    lt.ready();
    tick(199);
    assert.equal(lt.phase, 'skeleton');
    tick(1);
    assert.equal(lt.phase, 'content');
});

test('data already here with delay 0 is content, never the skeleton (a dialog that waited for it)', (t) => {
    const tick = clock(t);
    const { lt, seen } = timer({ delay: 0, ready: true });
    assert.equal(lt.phase, 'content');
    tick(1000);
    assert.deepEqual(seen, []);
});

test('dispose stops the timers', (t) => {
    const tick = clock(t);
    const { lt, seen } = timer();
    lt.dispose();
    tick(5000);
    assert.equal(lt.phase, 'wait');
    assert.deepEqual(seen, []);
    mock.timers.reset();
});
