import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { contain, cover, flightFrames } from './viewerFlight.ts';

const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, `${a} ≠ ${b}`);
const nums = (s: unknown) =>
    String(s)
        .match(/-?[\d.]+(?:e-?\d+)?/g)!
        .map(Number);

describe('viewerFlight', () => {
    it('fits and covers a picture', () => {
        assert.deepEqual(contain({ x: 0, y: 0, w: 400, h: 400 }, 2), { x: 0, y: 100, w: 400, h: 200 });
        assert.deepEqual(cover({ x: 10, y: 10, w: 100, h: 100 }, 2), { x: -40, y: 10, w: 200, h: 100 });
    });
    it('starts on the tile and lands exactly on the picture', () => {
        const to = { x: 0, y: 100, w: 400, h: 200 };
        const tile = { x: 10, y: 10, w: 100, h: 100 };
        const f = flightFrames(tile, cover(tile, 2), to, [0, 0.5, 1]);
        // the clip: the tile's square at first, none at the end
        const [cx, cy, csx, csy] = nums(f.clip[0]!.transform);
        near(cx!, 10);
        near(cy!, -90);
        near(csx!, 0.25);
        near(csy!, 0.5);
        assert.deepEqual(nums(f.clip[2]!.transform), [0, 0, 1, 1]);
        assert.deepEqual(nums(f.pic[2]!.transform), [0, 0, 1, 1]);
        // the picture keeps its shape: its scales on screen (clip × picture) are equal on both axes
        for (const k of [0, 1]) {
            const c = nums(f.clip[k]!.transform);
            const p = nums(f.pic[k]!.transform);
            near(c[2]! * p[2]!, c[3]! * p[3]!);
        }
    });
});
