import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { applyToPixels, cleanLook, FILTERS, pipelineOf, type Look } from './editorColor.ts';
import { canvasToSource, shadeColor } from './editorGl.ts';
import { apply, outputMatrix, NO_GEOMETRY, type Geometry } from './editorGeometry.ts';

// The preview's colours (the shader, through its TypeScript copy) against the saved file's (the CPU
// loop over a canvas's bytes): within one step of 255 on every channel
const LOOKS: Look[] = [
    ...FILTERS.map((f) => cleanLook({ filter: f.id, strength: 100, adjust: {} })),
    cleanLook({ filter: 'sepia', strength: 60, adjust: { exposure: 20, contrast: -15 } }),
    cleanLook({
        filter: 'none',
        adjust: { brightness: 30, highlights: -40, shadows: 50, saturation: -20, warmth: 25 },
    }),
    cleanLook({ filter: 'film', strength: 35, adjust: { exposure: -60, contrast: 80, warmth: -100 } }),
    cleanLook({ filter: 'vivid', adjust: { exposure: 100, brightness: -100, saturation: 100 } }),
];
// Sample pixels: a grid through the colour cube, plus greys and the corners
function samples(): number[] {
    const out: number[] = [];
    for (let r = 0; r < 256; r += 17)
        for (let g = 0; g < 256; g += 17) for (let b = 0; b < 256; b += 51) out.push(r, g, b, 255);
    for (let v = 0; v < 256; v++) out.push(v, v, v, 255);
    return out;
}

describe('GPU and CPU colours agree', () => {
    for (const look of LOOKS) {
        it(`${look.filter} ${JSON.stringify(look.adjust)}`, () => {
            const p = pipelineOf(look);
            const px = new Uint8ClampedArray(samples());
            const cpu = new Uint8ClampedArray(px);
            applyToPixels(cpu, p);
            let worst = 0;
            for (let i = 0; i < px.length; i += 4) {
                const gpu = shadeColor(p, [px[i]! / 255, px[i + 1]! / 255, px[i + 2]! / 255]);
                // the GPU writes 8 bits per channel, rounded
                for (let c = 0; c < 3; c++) worst = Math.max(worst, Math.abs(Math.round(gpu[c]! * 255) - cpu[i + c]!));
            }
            assert.ok(worst <= 1, `off by ${worst}`);
        });
    }
});

describe('canvasToSource', () => {
    const src = { w: 4000, h: 3000 };
    const cases: Geometry[] = [
        NO_GEOMETRY,
        { rot90: 1, flipH: true, flipV: false, angle: 12.5, crop: { x: 300, y: 200, w: 1800, h: 2400 } },
        { rot90: 3, flipH: false, flipV: true, angle: -30, crop: null },
    ];
    for (const g of cases) {
        it(`undoes the drawing's transform (rot90 ${g.rot90}, angle ${g.angle})`, () => {
            const scale = 0.17;
            const inv = canvasToSource(src, g, scale);
            const m = outputMatrix(src, g);
            for (const p of [
                { x: 0, y: 0 },
                { x: 1234, y: 987 },
                { x: 3999, y: 2999 },
            ]) {
                const o = apply(m, p);
                const back = apply(inv, { x: o.x * scale, y: o.y * scale });
                assert.ok(Math.abs(back.x - p.x) < 1e-6 && Math.abs(back.y - p.y) < 1e-6);
            }
        });
    }
});
