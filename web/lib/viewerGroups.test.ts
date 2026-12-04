import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { groupOf, step, type GroupAt, type StepInput } from './viewerGroups.ts';

// Three posts: a single picture (0), a gallery of 3 (1–3), a gallery of 2 (4–5), a single (6)
const posts = [
    { start: 0, count: 1 },
    { start: 1, count: 3 },
    { start: 4, count: 2 },
    { start: 6, count: 1 },
];
const groupAt: GroupAt = (i) => posts.find((p) => i >= p.start && i < p.start + p.count) ?? null;
const base: StepInput = { index: 0, total: 7, groupAt, dir: 1, axis: 'x', hint: null, now: 1000 };

describe('viewerGroups', () => {
    it('finds the post of an item, a lone item being its own', () => {
        assert.deepEqual(groupOf(2, groupAt), { start: 1, count: 3 });
        assert.deepEqual(groupOf(9, groupAt), { start: 9, count: 1 });
    });
    it('moves inside a post', () => {
        assert.deepEqual(step({ ...base, index: 1 }), { kind: 'move', to: 2 });
        assert.deepEqual(step({ ...base, index: 3, dir: -1 }), { kind: 'move', to: 2 });
    });
    it('at the last picture, hints first, then goes on while the hint lasts', () => {
        assert.deepEqual(step({ ...base, index: 3 }), { kind: 'hint', dir: 1 });
        assert.deepEqual(step({ ...base, index: 3, hint: { dir: 1, until: 2000 } }), { kind: 'move', to: 4 });
        // expired, or the other way: hints again
        assert.deepEqual(step({ ...base, index: 3, hint: { dir: 1, until: 900 } }), { kind: 'hint', dir: 1 });
        assert.deepEqual(step({ ...base, index: 3, hint: { dir: -1, until: 2000 } }), { kind: 'hint', dir: 1 });
    });
    it('at the first picture going back, hints, then lands on the previous post’s last picture', () => {
        assert.deepEqual(step({ ...base, index: 4, dir: -1 }), { kind: 'hint', dir: -1 });
        assert.deepEqual(step({ ...base, index: 4, dir: -1, hint: { dir: -1, until: 2000 } }), { kind: 'move', to: 3 });
    });
    it('a post of one picture moves on without a hint, and the ends stop', () => {
        assert.deepEqual(step({ ...base, index: 0 }), { kind: 'move', to: 1 });
        assert.deepEqual(step({ ...base, index: 6, dir: -1 }), { kind: 'move', to: 5 });
        assert.deepEqual(step({ ...base, index: 6 }), { kind: 'none' });
        assert.deepEqual(step({ ...base, index: 0, dir: -1 }), { kind: 'none' });
    });
    it('up and down jump from post to post, landing on the first picture', () => {
        assert.deepEqual(step({ ...base, index: 2, axis: 'y' }), { kind: 'move', to: 4 });
        assert.deepEqual(step({ ...base, index: 5, axis: 'y', dir: -1 }), { kind: 'move', to: 1 });
        assert.deepEqual(step({ ...base, index: 1, axis: 'y', dir: -1 }), { kind: 'move', to: 0 });
        assert.deepEqual(step({ ...base, index: 0, axis: 'y', dir: -1 }), { kind: 'none' });
        assert.deepEqual(step({ ...base, index: 6, axis: 'y' }), { kind: 'none' });
    });
});
