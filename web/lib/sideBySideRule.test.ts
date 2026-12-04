import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { decideSide } from './sideBySideRule.ts';
import type { Fold } from './fold.ts';

const rect = (x: number, y: number, width: number, height: number) => ({ x, y, width, height }) as DOMRectReadOnly;
const book: Fold = { dir: 'x', a: rect(0, 0, 420, 900), b: rect(440, 0, 420, 900) };
const table: Fold = { dir: 'y', a: rect(0, 0, 840, 440), b: rect(0, 460, 840, 440) };

describe('sideBySide', () => {
    it('automatic: a phone upright stacks, an open foldable, a laptop and a desktop go side by side', () => {
        assert.equal(decideSide('auto', 360, 800, 1100, null), false);
        assert.equal(decideSide('auto', 840, 900, 1100, null), true);
        assert.equal(decideSide('auto', 690, 830, 1100, null), true);
        assert.equal(decideSide('auto', 1200, 800, 1100, null), true);
        assert.equal(decideSide('auto', 1600, 1000, 1100, null), true);
    });
    it('automatic: a tablet held upright stays stacked below the desktop width, a phone on its side splits', () => {
        assert.equal(decideSide('auto', 768, 1024, 1100, null), false);
        assert.equal(decideSide('auto', 1024, 1366, 1100, null), false);
        // the editor's desktop width is 900, as before
        assert.equal(decideSide('auto', 1000, 1400, 900, null), true);
        assert.equal(decideSide('auto', 800, 360, 1100, null), true);
    });
    it('a fold: side by side on an upright hinge, stacked on a tabletop one', () => {
        assert.equal(decideSide('auto', 860, 900, 1100, book), true);
        assert.equal(decideSide('auto', 840, 900, 1100, table), false);
        assert.equal(decideSide('never', 860, 900, 1100, book), false);
    });
    it('always from 600 px, never below the desktop width', () => {
        assert.equal(decideSide('always', 768, 1024, 1100, null), true);
        assert.equal(decideSide('always', 360, 800, 1100, null), false);
        assert.equal(decideSide('never', 840, 900, 1100, null), false);
        assert.equal(decideSide('never', 1000, 700, 900, null), false);
        assert.equal(decideSide('never', 1600, 1000, 1100, null), true);
    });
});
