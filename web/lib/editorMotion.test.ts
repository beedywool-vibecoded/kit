import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { apply, flip, NO_GEOMETRY, straighten, turn, type Mat } from './editorGeometry.ts';
import { between, matOf, poseFromStyle, poseOf, screenMatrix } from './editorMotion.ts';

const near = (a: number, b: number, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} ≠ ${b}`);
const sameMat = (m: Mat, n: Mat) => m.forEach((v, i) => near(v, n[i]!));
const src = { w: 400, h: 300 };

describe('editorMotion', () => {
    it('a pose and its matrix are the same move', () => {
        const pivot = { x: 120, y: 80 };
        for (const p of [
            { x: 10, y: -4, rot: 90, sx: 0.75, sy: 0.75 },
            { x: 0, y: 0, rot: -12, sx: -1, sy: 1 },
            { x: 3, y: 7, rot: 30, sx: 1.2, sy: -1.2 },
        ]) {
            const back = poseOf(matOf(p, pivot), pivot);
            sameMat(matOf(back, pivot), matOf(p, pivot));
        }
    });
    it('a quarter turn shows the new picture turned back to where the old one was', () => {
        const g0 = { ...NO_GEOMETRY };
        const g1 = turn(src, g0, 1);
        // Old: 400 × 300 at k = 1 from (0, 0); new: 300 × 400 at k = 0.75 from (37.5, 0)
        const m0 = screenMatrix(src, g0, { k: 1, ox: 0, oy: 0 });
        const m1 = screenMatrix(src, g1, { k: 0.75, ox: 37.5, oy: 0 });
        const t = between(m0, m1);
        const pivot = { x: 37.5 + 112.5, y: 150 };
        const p = poseOf(t, pivot);
        near(p.rot, -90);
        near(p.sx, 1 / 0.75);
        near(p.sy, 1 / 0.75);
        // the new picture's centre lands on the old one's
        const c = apply(t, pivot);
        near(c.x, 200);
        near(c.y, 150);
    });
    it('a flip is a squeeze on its own axis, not half a turn', () => {
        const v = { k: 1, ox: 0, oy: 0 };
        const h = poseOf(
            between(screenMatrix(src, NO_GEOMETRY, v), screenMatrix(src, flip(src, NO_GEOMETRY, 'h'), v)),
            {
                x: 200,
                y: 150,
            }
        );
        near(h.rot, 0);
        near(h.sx, -1);
        near(h.sy, 1);
        const up = poseOf(
            between(screenMatrix(src, NO_GEOMETRY, v), screenMatrix(src, flip(src, NO_GEOMETRY, 'v'), v)),
            { x: 200, y: 150 }
        );
        near(Math.abs(up.rot) % 180, 0);
        near(up.sx * up.sy, -1);
        near(up.sy, -1);
    });
    it('straightening turns by the difference of the angles', () => {
        const v = { k: 1, ox: 0, oy: 0 };
        const p = poseOf(
            between(screenMatrix(src, straighten(NO_GEOMETRY, 10), v), screenMatrix(src, NO_GEOMETRY, v)),
            { x: 200, y: 150 }
        );
        near(p.rot, 10);
        assert.ok(p.sx > 1);
    });
    it('reads the computed properties, still or moving', () => {
        assert.deepEqual(poseFromStyle({ translate: 'none', rotate: 'none', scale: 'none' }), {
            x: 0,
            y: 0,
            rot: 0,
            sx: 1,
            sy: 1,
        });
        assert.deepEqual(poseFromStyle({ translate: '12.5px -3px', rotate: '-45deg', scale: '0.5 -1' }), {
            x: 12.5,
            y: -3,
            rot: -45,
            sx: 0.5,
            sy: -1,
        });
        assert.equal(poseFromStyle({ translate: '4px', rotate: 'z 30deg', scale: '2' }).sy, 2);
        assert.equal(poseFromStyle({ translate: '4px', rotate: '0 0 1 30deg', scale: '2' }).rot, 30);
    });
});
