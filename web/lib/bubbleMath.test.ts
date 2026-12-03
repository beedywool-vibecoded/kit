import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bubbleBounds, panelSide, placeOf, readPos, settle, type Screen } from './bubbleMath.ts';

const phone: Screen = { vw: 360, vh: 780, size: 56, phone: true, onPage: true, fab: false };
const wide: Screen = { vw: 1280, vh: 800, size: 56, phone: false, onPage: true, fab: false };

test('phone: 16 px from the edges (the FAB margin), above the bottom bar', () => {
    const b = bubbleBounds(phone);
    assert.equal(b.left, 16);
    assert.equal(b.right, 360 - 16 - 56);
    assert.equal(b.top, 16);
    assert.equal(b.bottom, 780 - 16 - 56 - 64);
    assert.equal(b.bottomRight, b.bottom);
});

test('computer: 24 px from the edges, clear of the rail on the left', () => {
    const b = bubbleBounds(wide);
    assert.equal(b.left, 24 + 96);
    assert.equal(b.right, 1280 - 24 - 56);
    assert.equal(b.bottom, 800 - 24 - 56);
});

test('in a dialog or full screen, no rail and no bar to keep clear of', () => {
    assert.equal(bubbleBounds({ ...wide, onPage: false }).left, 24);
    assert.equal(bubbleBounds({ ...phone, onPage: false }).bottom, 780 - 16 - 56);
});

test('the safe area lifts it on a phone', () => {
    assert.equal(bubbleBounds({ ...phone, inset: 20 }).bottom, 780 - 20 - 16 - 56 - 64);
    // and the FAB with it
    const b = bubbleBounds({ ...phone, inset: 20, fab: true });
    assert.equal(b.bottomRight + 56, 780 - 20 - 64 - 16 - 56 - 16);
});

test('with a FAB, the right side stops 16 px above it, the left side does not', () => {
    const b = bubbleBounds({ ...phone, fab: true });
    // the FAB's top: 780 - 64 - 16 - 56 = 644; the bubble's bottom 16 px above it
    assert.equal(b.bottomRight + 56, 644 - 16);
    assert.equal(b.bottom, 780 - 16 - 56 - 64);
    const w = bubbleBounds({ ...wide, fab: true });
    assert.equal(w.bottomRight + 56, 800 - 24 - 56 - 16);
    // A FAB under a dialog doesn't count
    const d = bubbleBounds({ ...wide, fab: true, onPage: false });
    assert.equal(d.bottomRight, d.bottom);
});

test('by default: right side, just above the FAB', () => {
    const s = { ...phone, fab: true };
    const b = bubbleBounds(s);
    const at = placeOf(readPos(null), b, s);
    // the same right margin as the FAB: the two line up
    assert.deepEqual(at, { x: 360 - 16 - 56, y: b.bottomRight });
    // never on the FAB: the bubble's bottom is above the FAB's top
    assert.ok(at.y + 56 <= 780 - 64 - 16 - 56);
});

test('a height is clamped into the bounds', () => {
    const b = bubbleBounds(phone);
    assert.equal(placeOf({ side: 'left', y: 0 }, b, phone).y, b.top);
    assert.equal(placeOf({ side: 'left', y: 1 }, b, phone).y, b.bottom);
    assert.equal(placeOf({ side: 'left', y: 0.5 }, b, phone).y, 390 - 28);
});

test('let go: the nearest side, the height kept, the FAB avoided', () => {
    const s = { ...phone, fab: true };
    const b = bubbleBounds(s);
    assert.equal(settle({ x: 40, y: 300 }, b, s).side, 'left');
    assert.equal(settle({ x: 200, y: 300 }, b, s).side, 'right');
    const p = settle({ x: 120, y: 300 }, b, s);
    assert.equal(placeOf(p, b, s).y, 300);
    // dropped on the FAB: it settles above it
    const onFab = settle({ x: 300, y: 660 }, b, s);
    assert.equal(placeOf(onFab, b, s).y, b.bottomRight);
    // dropped low on the left (no FAB there): as low as the bar allows
    const low = settle({ x: 10, y: 760 }, b, s);
    assert.equal(placeOf(low, b, s).y, b.bottom);
    // dragged off the top
    assert.equal(placeOf(settle({ x: 10, y: -80 }, b, s), b, s).y, b.top);
});

test('a kept spot survives a resize as a share of the height', () => {
    const p = settle({ x: 300, y: 400 - 28 }, bubbleBounds(wide), wide);
    assert.equal(p.y, 0.5);
    const tall = { ...wide, vh: 1000 };
    assert.equal(placeOf(p, bubbleBounds(tall), tall).y, 500 - 28);
});

test('what was kept is checked', () => {
    assert.deepEqual(readPos('{"side":"left","y":0.3}'), { side: 'left', y: 0.3 });
    for (const bad of ['', 'nope', '{"side":"up","y":0.3}', '{"side":"left"}', '{"side":"left","y":4}'])
        assert.deepEqual(readPos(bad), { side: 'right', y: null });
});

test('the panel opens towards the middle', () => {
    assert.deepEqual(panelSide({ x: 292, y: 600 }, phone), { below: false, right: true });
    assert.deepEqual(panelSide({ x: 16, y: 40 }, phone), { below: true, right: false });
});

test('an app may start the bubble elsewhere until it is moved', () => {
    assert.deepEqual(readPos(null, { side: 'left', y: 0.4 }), { side: 'left', y: 0.4 });
    assert.deepEqual(readPos('{"side":"right","y":0.5}', { side: 'left', y: 0.4 }), { side: 'right', y: 0.5 });
});
