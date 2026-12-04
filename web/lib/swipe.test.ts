import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { rubberBand, swipeAxis, swipeDecision, type SwipeInput } from './swipe.ts';

const base: SwipeInput = {
    axis: 'x',
    dx: 0,
    dy: 0,
    vx: 0,
    vy: 0,
    width: 400,
    height: 800,
    hasPrev: true,
    hasNext: true,
};

describe('swipe', () => {
    it('tells the axis once the finger moved enough', () => {
        assert.equal(swipeAxis(3, 4), null);
        assert.equal(swipeAxis(30, 4), 'x');
        assert.equal(swipeAxis(-5, 30), 'y');
    });
    it('moves on past a quarter of the width', () => {
        assert.equal(swipeDecision({ ...base, dx: -120 }), 'next');
        assert.equal(swipeDecision({ ...base, dx: 120 }), 'prev');
        assert.equal(swipeDecision({ ...base, dx: -80 }), 'stay');
    });
    it('a flick moves on even when short, not when it goes back', () => {
        assert.equal(swipeDecision({ ...base, dx: -40, vx: -0.8 }), 'next');
        assert.equal(swipeDecision({ ...base, dx: -40, vx: 0.8 }), 'stay');
        assert.equal(swipeDecision({ ...base, dx: -10, vx: -2 }), 'stay');
    });
    it('stays at the ends', () => {
        assert.equal(swipeDecision({ ...base, dx: -300, hasNext: false }), 'stay');
        assert.equal(swipeDecision({ ...base, dx: 300, hasPrev: false }), 'stay');
    });
    it('a pull down closes, a push up does not', () => {
        assert.equal(swipeDecision({ ...base, axis: 'y', dy: 160 }), 'close');
        assert.equal(swipeDecision({ ...base, axis: 'y', dy: 60, vy: 1 }), 'close');
        assert.equal(swipeDecision({ ...base, axis: 'y', dy: 60 }), 'stay');
        assert.equal(swipeDecision({ ...base, axis: 'y', dy: -300 }), 'stay');
    });
    it('the rubber band resists more and more, never past the width', () => {
        const a = rubberBand(100, 400);
        const b = rubberBand(400, 400);
        assert.ok(a > 0);
        assert.ok(a < 100);
        assert.ok((b - a) / 300 < a / 100);
        assert.ok(rubberBand(10_000, 400) < 400);
        assert.equal(rubberBand(-100, 400), -a);
    });
});
