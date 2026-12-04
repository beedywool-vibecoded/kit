import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
    applyColor,
    applyToPixels,
    cleanLook,
    effectiveAdjust,
    isPlain,
    NO_ADJUST,
    NO_LOOK,
    pipelineOf,
    toneOf,
    type Look,
} from './editorColor.ts';

const look = (l: Partial<Look> & { adjust?: Partial<Look['adjust']> }): Look => ({
    ...NO_LOOK,
    ...l,
    adjust: { ...NO_ADJUST, ...l.adjust },
});
const near = (a: number, b: number, eps = 1e-4) => assert.ok(Math.abs(a - b) < eps, `${a} ≈ ${b}`);

describe('colour', () => {
    it('changes nothing with no look', () => {
        assert.ok(isPlain(NO_LOOK));
        const p = pipelineOf(NO_LOOK);
        const [r, g, b] = applyColor(p, 0.2, 0.5, 0.9);
        near(r, 0.2);
        near(g, 0.5);
        near(b, 0.9);
        const px = new Uint8ClampedArray([10, 128, 250, 255]);
        applyToPixels(px, p);
        assert.deepEqual([...px], [10, 128, 250, 255]);
    });
    it('brightens, darkens and keeps black and white with brightness', () => {
        const a = { ...NO_ADJUST, brightness: 50 };
        assert.ok(toneOf(0.5, a) > 0.5);
        assert.equal(toneOf(0, a), 0);
        assert.equal(toneOf(1, a), 1);
        assert.ok(toneOf(0.5, { ...NO_ADJUST, exposure: -50 }) < 0.5);
    });
    it('turns grey with mono and keeps grey with any saturation', () => {
        const [r, g, b] = applyColor(pipelineOf(look({ filter: 'mono' })), 1, 0, 0);
        near(r, g);
        near(g, b);
        const [x, y, z] = applyColor(pipelineOf(look({ adjust: { saturation: 80 } })), 0.4, 0.4, 0.4);
        near(x, 0.4);
        near(y, 0.4);
        near(z, 0.4);
    });
    it('warms: more red, less blue', () => {
        const [r, , b] = applyColor(pipelineOf(look({ adjust: { warmth: 100 } })), 0.5, 0.5, 0.5);
        assert.ok(r > 0.5 && b < 0.5);
    });
    it('adds a filter’s share at its strength', () => {
        assert.equal(effectiveAdjust(look({ filter: 'vivid', strength: 50 })).saturation, 17.5);
        assert.ok(isPlain(look({ filter: 'vivid', strength: 0 })));
    });
    it('cleans a look from outside', () => {
        const l = cleanLook({ adjust: { exposure: 900, warmth: 'x' }, filter: 'nope', strength: -3 });
        assert.equal(l.adjust.exposure, 100);
        assert.equal(l.adjust.warmth, 0);
        assert.equal(l.filter, 'none');
        assert.equal(l.strength, 0);
    });
});

describe('colour, the same numbers as the server (docs/editor.md)', () => {
    const cases: [Look, [number, number, number], [number, number, number]][] = [
        [look({ filter: 'vivid', strength: 100 }), [0.2, 0.5, 0.8], [0.0512, 0.517, 0.9827]],
        [
            look({ filter: 'sepia', strength: 60, adjust: { exposure: 20, contrast: -15 } }),
            [0.9, 0.4, 0.1],
            [0.8302, 0.5899, 0.3793],
        ],
        [
            look({ adjust: { brightness: 30, highlights: -40, shadows: 50, saturation: -20, warmth: 25 } }),
            [0.05, 0.3, 0.6],
            [0.2427, 0.3924, 0.5644],
        ],
    ];
    for (const [l, input, out] of cases)
        it(`${l.filter} ${JSON.stringify(input)}`, () => {
            const got = applyColor(pipelineOf(l), ...input);
            got.forEach((v, i) => near(v, out[i]!, 1e-4));
        });
});
