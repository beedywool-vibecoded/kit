import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { contain, cover, flightFrames } from './viewerFlight.ts';

// (the keyframes round to a hundredth of a pixel)
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 0.02, `${a} ≠ ${b}`);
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
        const f = flightFrames(tile, cover(tile, 2), to, [0, 0.5, 1], 16);
        // At first the picture covers the tile at half its size, cut to the tile's square and corners
        assert.deepEqual(nums(f[0]!.transform), [-40, -90, 0.5]);
        assert.deepEqual(nums(f[0]!.clipPath), [0, 100, 0, 100, 32]);
        // At the end it is whole, in its place, its corners square
        assert.deepEqual(nums(f[2]!.transform), [0, 0, 1]);
        assert.deepEqual(nums(f[2]!.clipPath), [0, 0, 0, 0, 0]);
        // Midway the window is halfway between the tile and the picture, on screen
        const [x, y, k] = nums(f[1]!.transform) as [number, number, number];
        const [top, right, , left] = nums(f[1]!.clipPath) as [number, number, number, number];
        near(to.x + x + left * k, 5);
        near(to.y + y + top * k, 55);
        near((to.w - left - right) * k, 250);
    });
});
