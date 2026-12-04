import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
    dialRest,
    dialScale,
    dragDial,
    keyDial,
    niceTick,
    stripCount,
    stripTimes,
    timeAt,
    TICK_PX,
    xAt,
} from './editorScrub.ts';

describe('dial', () => {
    it('picks round tick sizes', () => {
        assert.equal(niceTick(-100, 100), 5);
        assert.equal(niceTick(-45, 45), 2);
        assert.equal(niceTick(0, 100), 2);
        assert.equal(niceTick(0, 10, 100), 0.1);
    });
    it('measures the ruler from its ticks', () => {
        const s = dialScale(-100, 100, 5);
        assert.equal(s.unitsPerPx, 5 / TICK_PX);
        assert.equal(s.width, 320);
    });
    it('moves the other way to the finger, stepped and kept in range', () => {
        assert.equal(dragDial(0, -16, 0.5, -100, 100, 1), 8);
        assert.equal(dragDial(0, 16, 0.5, -100, 100, 1), -8);
        assert.equal(dragDial(90, -100, 0.5, -100, 100, 1), 100);
        assert.equal(dragDial(0, -3, 0.5, -45, 45, 0.5), 1.5);
    });
    it('steps with the keys', () => {
        assert.equal(keyDial(0, 'ArrowRight', -100, 100, 1), 1);
        assert.equal(keyDial(0, 'PageDown', -100, 100, 1), -20);
        assert.equal(keyDial(99, 'PageUp', -100, 100, 1), 100);
        assert.equal(keyDial(5, 'Home', -100, 100, 1), -100);
        assert.equal(keyDial(5, 'x', -100, 100, 1), null);
    });
    it('rests on zero when it can', () => {
        assert.equal(dialRest(-45, 45), 0);
        assert.equal(dialRest(8, 40), 8);
    });
});

describe('filmstrip', () => {
    it('fills the strip with frames of the video’s shape', () => {
        assert.equal(stripCount(320, 48, 16 / 9), 4);
        assert.equal(stripCount(320, 48, 9 / 16), 12);
        assert.equal(stripCount(0, 48, 1), 1);
        assert.equal(stripCount(10000, 10, 1), 40);
    });
    it('takes each frame from the middle of its slot, inside the video', () => {
        assert.deepEqual(stripTimes(4, 4), [0.5, 1.5, 2.5, 3.5]);
        assert.deepEqual(stripTimes(0.04, 2), [0, 0]);
    });
    it('turns positions into times and back', () => {
        assert.equal(timeAt(150, 300, 6), 3);
        assert.equal(timeAt(-10, 300, 6), 0);
        assert.equal(xAt(3, 300, 6), 150);
        assert.equal(xAt(9, 300, 6), 300);
        assert.equal(xAt(1, 300, 0), 0);
    });
});
