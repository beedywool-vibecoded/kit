import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
    apply,
    cleanCrop,
    coverScale,
    dragCrop,
    fitRatio,
    flip,
    frameMatrix,
    frameSize,
    invert,
    isPlainGeometry,
    multiply,
    NO_GEOMETRY,
    outputMatrix,
    outputSize,
    remap,
    straighten,
    turn,
    previewScale,
    workingSide,
    workingSize,
    type Geometry,
} from './editorGeometry.ts';

const src = { w: 400, h: 200 };
const near = (a: number, b: number, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} ≈ ${b}`);
const nearPt = (p: { x: number; y: number }, q: { x: number; y: number }) => (near(p.x, q.x), near(p.y, q.y));

describe('frame', () => {
    it('leaves the picture as it is with no change', () => {
        nearPt(apply(frameMatrix(src, NO_GEOMETRY), { x: 10, y: 20 }), { x: 10, y: 20 });
        assert.ok(isPlainGeometry(src, NO_GEOMETRY));
    });
    it('turns a quarter clockwise: the top left corner goes to the top right', () => {
        const g = turn(src, NO_GEOMETRY, 1);
        assert.equal(g.rot90, 1);
        assert.deepEqual(frameSize(src, g.rot90), { w: 200, h: 400 });
        nearPt(apply(frameMatrix(src, g), { x: 0, y: 0 }), { x: 200, y: 0 });
        nearPt(apply(frameMatrix(src, g), { x: 400, y: 0 }), { x: 200, y: 400 });
    });
    it('turns left and right back to where it was, flipped or not', () => {
        for (const start of [NO_GEOMETRY, flip(src, NO_GEOMETRY, 'h')]) {
            const g = turn(src, turn(src, start, 1), -1);
            assert.equal(g.rot90, start.rot90);
        }
    });
    it('turns what shows the same way whether flipped or not', () => {
        const flipped = flip(src, NO_GEOMETRY, 'h');
        const g = turn(src, flipped, 1);
        // The flipped picture's top left (the source's top right) goes to the top right
        nearPt(apply(frameMatrix(src, g), { x: 400, y: 0 }), { x: 200, y: 0 });
    });
    it('mirrors sideways and back', () => {
        const g = flip(src, NO_GEOMETRY, 'h');
        nearPt(apply(frameMatrix(src, g), { x: 0, y: 0 }), { x: 400, y: 0 });
        assert.deepEqual(flip(src, g, 'h'), { ...NO_GEOMETRY });
    });
    it('straightens and grows enough to cover the frame', () => {
        assert.equal(coverScale({ w: 400, h: 200 }, 0), 1);
        const g = straighten(NO_GEOMETRY, 10);
        const m = frameMatrix(src, g);
        const inv = invert(m);
        // Every frame corner shows a point of the picture
        for (const c of [
            { x: 0, y: 0 },
            { x: 400, y: 0 },
            { x: 0, y: 200 },
            { x: 400, y: 200 },
        ]) {
            const p = apply(inv, c);
            assert.ok(p.x >= -1e-6 && p.x <= 400 + 1e-6 && p.y >= -1e-6 && p.y <= 200 + 1e-6);
        }
        assert.equal(straighten(NO_GEOMETRY, 90).angle, 45);
    });
    it('crops: the output starts at the crop corner', () => {
        const g: Geometry = { ...NO_GEOMETRY, crop: { x: 50, y: 20, w: 100, h: 80 } };
        nearPt(apply(outputMatrix(src, g), { x: 50, y: 20 }), { x: 0, y: 0 });
        assert.deepEqual(outputSize(src, g), { w: 100, h: 80 });
        assert.equal(isPlainGeometry(src, g), false);
    });
    it('turns the crop with the picture', () => {
        const g: Geometry = { ...NO_GEOMETRY, crop: { x: 0, y: 0, w: 100, h: 50 } };
        const t = turn(src, g, 1);
        assert.deepEqual(t.crop, { x: 150, y: 0, w: 50, h: 100 });
        // The same part of the picture is cut
        const p = apply(invert(frameMatrix(src, t)), { x: t.crop!.x + 1, y: t.crop!.y + 1 });
        assert.ok(p.x <= 100 && p.y <= 50);
    });
    it('remaps frame points so they stay on the same part of the picture', () => {
        const a = NO_GEOMETRY;
        const b = turn(src, a, 1);
        const m = remap(src, a, b);
        const p = { x: 30, y: 40 };
        nearPt(apply(m, apply(frameMatrix(src, a), p)), apply(frameMatrix(src, b), p));
        nearPt(apply(multiply(invert(m), m), p), p);
    });
});

describe('crop', () => {
    const frame = { w: 400, h: 200 };
    it('fits a ratio in the frame, centred', () => {
        assert.deepEqual(fitRatio(frame, 1), { x: 100, y: 0, w: 200, h: 200 });
        assert.deepEqual(fitRatio(frame, 4), { x: 0, y: 50, w: 400, h: 100 });
    });
    it('drags a corner freely, inside the frame', () => {
        const c = dragCrop({ x: 0, y: 0, w: 400, h: 200 }, 'se', -100, -50, frame, null);
        assert.deepEqual(c, { x: 0, y: 0, w: 300, h: 150 });
        const out = dragCrop({ x: 0, y: 0, w: 300, h: 150 }, 'se', 500, 500, frame, null);
        assert.deepEqual(out, { x: 0, y: 0, w: 400, h: 200 });
    });
    it('keeps a minimum size', () => {
        const c = dragCrop({ x: 0, y: 0, w: 400, h: 200 }, 'nw', 1000, 1000, frame, null, 32);
        assert.equal(c.w, 32);
        assert.equal(c.h, 32);
    });
    it('keeps the ratio on a corner and on an edge', () => {
        const c = dragCrop({ x: 100, y: 0, w: 200, h: 200 }, 'se', -50, -10, frame, 1);
        near(c.w / c.h, 1);
        assert.equal(c.x, 100);
        const e = dragCrop({ x: 100, y: 50, w: 100, h: 100 }, 'e', 40, 0, frame, 1);
        near(e.w / e.h, 1);
        assert.ok(e.y >= 0 && e.y + e.h <= 200);
    });
    it('moves inside the frame', () => {
        assert.deepEqual(dragCrop({ x: 10, y: 10, w: 100, h: 100 }, 'move', 1000, -50, frame, null), {
            x: 300,
            y: 0,
            w: 100,
            h: 100,
        });
    });
    it('cleans a crop from outside', () => {
        assert.equal(cleanCrop({ x: 0, y: 0, w: 400, h: 200 }, frame), null);
        assert.deepEqual(cleanCrop({ x: -5, y: 10, w: 9999, h: 50 }, frame), { x: 0, y: 10, w: 400, h: 50 });
    });
});

describe('preview sizes', () => {
    it('the working copy covers the screen with room for a crop, 1536 to 4096 px', () => {
        // a phone, 2x: 360 × 780 CSS pixels → 780 × 2 × 1.5 = 2340 → 2560
        assert.equal(workingSide({ w: 360, h: 780 }, 2), 2560);
        // a computer at 1x: 1280 × 860 → 1920 → 2048
        assert.equal(workingSide({ w: 1280, h: 860 }, 1), 2048);
        assert.equal(workingSide({ w: 200, h: 300 }, 1), 1536);
        assert.equal(workingSide({ w: 3840, h: 2160 }, 2), 4096);
    });
    it('shrinks a large photo to that side, never enlarges a small one', () => {
        assert.deepEqual(workingSize({ w: 6000, h: 4000 }, 2048), { w: 2048, h: 1365, scale: 2048 / 6000 });
        assert.deepEqual(workingSize({ w: 3000, h: 6000 }, 1536), { w: 768, h: 1536, scale: 0.256 });
        assert.deepEqual(workingSize({ w: 800, h: 600 }, 2048), { w: 800, h: 600, scale: 1 });
    });
    it('the preview canvas follows the fitted size × dpr in eighth-octave steps', () => {
        const pic = { w: 6000, h: 4000 };
        const k = previewScale(0.0547, 2, pic);
        assert.ok(k >= 0.0547 * 2 && k < 0.0547 * 2 * 1.091);
        // a sheet gliding a few pixels doesn't change it
        assert.equal(previewScale(0.0547, 2, pic), previewScale(0.0545, 2, pic));
        // at most 4096 px a side
        assert.equal(previewScale(2, 3, pic), 4096 / 6000);
    });
});
