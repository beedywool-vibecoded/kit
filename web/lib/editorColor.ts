// The editor's colour: the Adjust sliders and the preset filters, as plain maths so the picture
// editor (canvas pixels) and the server's video editing (an ffmpeg 3D LUT built from the same
// function, server/src/edit/color.ts) give the same result. Keep both files in step.
//
// One look = per-channel tone curve (exposure, brightness, contrast, highlights, shadows, a filter's
// faded blacks), then a 3 × 4 colour matrix (warmth, saturation, the filter's tint), then a clamp.
// The curve is one table of 256 values; the matrix is linear, so a pixel costs a lookup and a few
// multiplications.

export interface Adjust {
    /** each from -100 to 100, 0: unchanged */
    exposure: number;
    brightness: number;
    contrast: number;
    highlights: number;
    shadows: number;
    saturation: number;
    warmth: number;
}
export const ADJUST_KEYS = [
    'exposure',
    'brightness',
    'contrast',
    'highlights',
    'shadows',
    'saturation',
    'warmth',
] as const satisfies readonly (keyof Adjust)[];
export const NO_ADJUST: Adjust = {
    exposure: 0,
    brightness: 0,
    contrast: 0,
    highlights: 0,
    shadows: 0,
    saturation: 0,
    warmth: 0,
};

export type FilterId = 'none' | 'vivid' | 'warm' | 'cool' | 'mono' | 'noir' | 'sepia' | 'fade' | 'film' | 'dream';
/** A 3 × 4 matrix, rows r, g, b: [r, g, b, offset] each (values 0 to 1) */
export type Matrix = [number, number, number, number, number, number, number, number, number, number, number, number];
export const IDENTITY: Matrix = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
const GREY: Matrix = [0.2126, 0.7152, 0.0722, 0, 0.2126, 0.7152, 0.0722, 0, 0.2126, 0.7152, 0.0722, 0];
const SEPIA: Matrix = [0.393, 0.769, 0.189, 0, 0.349, 0.686, 0.168, 0, 0.272, 0.534, 0.131, 0];

export interface Filter {
    id: FilterId;
    label: string;
    adjust: Partial<Adjust>;
    matrix?: Matrix;
    /** blacks lifted to this (0 to 1): a faded print */
    fade?: number;
}
export const FILTERS: Filter[] = [
    { id: 'none', label: 'None', adjust: {} },
    { id: 'vivid', label: 'Vivid', adjust: { saturation: 35, contrast: 15 } },
    { id: 'warm', label: 'Warm', adjust: { warmth: 40, saturation: 10 } },
    { id: 'cool', label: 'Cool', adjust: { warmth: -40, brightness: 5 } },
    { id: 'mono', label: 'Mono', adjust: {}, matrix: GREY },
    { id: 'noir', label: 'Noir', adjust: { contrast: 40, shadows: -20 }, matrix: GREY },
    { id: 'sepia', label: 'Sepia', adjust: { contrast: 5 }, matrix: SEPIA },
    { id: 'fade', label: 'Fade', adjust: { saturation: -25, contrast: -10 }, fade: 0.12 },
    { id: 'film', label: 'Film', adjust: { warmth: 15, contrast: 10, saturation: -10 }, fade: 0.06 },
    {
        id: 'dream',
        label: 'Dream',
        adjust: { brightness: 15, highlights: 20, saturation: -10, warmth: 10 },
        fade: 0.05,
    },
];
export const filterOf = (id: FilterId) => FILTERS.find((f) => f.id === id) ?? FILTERS[0]!;

export interface Look {
    adjust: Adjust;
    filter: FilterId;
    /** how much of the filter, 0 to 100 */
    strength: number;
}
export const NO_LOOK: Look = { adjust: { ...NO_ADJUST }, filter: 'none', strength: 100 };

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const num = (v: unknown, lo: number, hi: number, def: number) =>
    typeof v === 'number' && Number.isFinite(v) ? clamp(v, lo, hi) : def;

/** A look from anywhere (saved, sent): every value in its range, unknown filters dropped. */
export function cleanLook(raw: unknown): Look {
    const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    const a = (r.adjust && typeof r.adjust === 'object' ? r.adjust : {}) as Record<string, unknown>;
    const adjust = { ...NO_ADJUST };
    for (const k of ADJUST_KEYS) adjust[k] = Math.round(num(a[k], -100, 100, 0));
    const filter = FILTERS.some((f) => f.id === r.filter) ? (r.filter as FilterId) : 'none';
    return { adjust, filter, strength: Math.round(num(r.strength, 0, 100, 100)) };
}

/** Nothing to do: the picture stays as it is. */
export function isPlain(look: Look): boolean {
    return (look.filter === 'none' || look.strength === 0) && ADJUST_KEYS.every((k) => !look.adjust[k]);
}

/** The sliders plus the filter's own share (at its strength). */
export function effectiveAdjust(look: Look): Adjust {
    const f = filterOf(look.filter);
    const k = look.strength / 100;
    const out = { ...NO_ADJUST };
    for (const key of ADJUST_KEYS) out[key] = clamp(look.adjust[key] + (f.adjust[key] ?? 0) * k, -100, 100);
    return out;
}

const smooth = (a: number, b: number, v: number) => {
    const t = clamp((v - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
};

/** The tone curve for one channel value (0 to 1). */
export function toneOf(v: number, a: Adjust, fade = 0): number {
    v *= 2 ** (a.exposure / 100);
    v = clamp(v, 0, 1) ** (2 ** (-a.brightness / 100));
    v = 0.5 + (v - 0.5) * (1 + a.contrast / 100);
    v += (a.highlights / 100) * 0.25 * smooth(0.5, 1, v);
    v += (a.shadows / 100) * 0.25 * (1 - smooth(0, 0.5, v));
    v = clamp(v, 0, 1);
    return fade + v * (1 - fade);
}

const mul = (a: Matrix, b: Matrix): Matrix => {
    const out = [...IDENTITY] as Matrix;
    for (let r = 0; r < 3; r++) {
        for (let c = 0; c < 3; c++)
            out[r * 4 + c] = a[r * 4]! * b[c]! + a[r * 4 + 1]! * b[4 + c]! + a[r * 4 + 2]! * b[8 + c]!;
        out[r * 4 + 3] = a[r * 4]! * b[3]! + a[r * 4 + 1]! * b[7]! + a[r * 4 + 2]! * b[11]! + a[r * 4 + 3]!;
    }
    return out;
};
const lerp = (a: Matrix, b: Matrix, k: number) => a.map((v, i) => v + (b[i]! - v) * k) as Matrix;

/** The colour matrix: warmth, then saturation, then the filter's tint (at its strength). */
export function matrixOf(look: Look): Matrix {
    const a = effectiveAdjust(look);
    const w = a.warmth / 100;
    const warm: Matrix = [1 + 0.15 * w, 0, 0, 0, 0, 1 + 0.02 * w, 0, 0, 0, 0, 1 - 0.15 * w, 0];
    const s = 1 + a.saturation / 100;
    const sat = lerp(GREY, IDENTITY, s);
    const f = filterOf(look.filter);
    const tint = f.matrix ? lerp(IDENTITY, f.matrix, look.strength / 100) : IDENTITY;
    return mul(tint, mul(sat, warm));
}

export interface Pipeline {
    /** the tone curve, 256 entries from 0 to 1 */
    curve: Float32Array;
    m: Matrix;
}
export function pipelineOf(look: Look): Pipeline {
    const a = effectiveAdjust(look);
    const fade = (filterOf(look.filter).fade ?? 0) * (look.strength / 100);
    const curve = new Float32Array(256);
    for (let i = 0; i < 256; i++) curve[i] = toneOf(i / 255, a, fade);
    return { curve, m: matrixOf(look) };
}

/** One colour (0 to 1 each) through a look: what the server's LUT holds at that point. */
export function applyColor(p: Pipeline, r: number, g: number, b: number): [number, number, number] {
    // Between two table entries: interpolated, so the LUT's grid points match the canvas exactly
    const t = (v: number) => {
        const x = clamp(v, 0, 1) * 255;
        const i = Math.min(254, Math.floor(x));
        return p.curve[i]! + (p.curve[i + 1]! - p.curve[i]!) * (x - i);
    };
    const R = t(r);
    const G = t(g);
    const B = t(b);
    const m = p.m;
    return [
        clamp(m[0] * R + m[1] * G + m[2] * B + m[3], 0, 1),
        clamp(m[4] * R + m[5] * G + m[6] * B + m[7], 0, 1),
        clamp(m[8] * R + m[9] * G + m[10] * B + m[11], 0, 1),
    ];
}

/** RGBA pixels (a canvas's ImageData) through a look, in place. */
export function applyToPixels(data: Uint8ClampedArray, p: Pipeline): void {
    const c = new Float32Array(256);
    for (let i = 0; i < 256; i++) c[i] = p.curve[i]! * 255;
    const m = p.m;
    const o0 = m[3] * 255;
    const o1 = m[7] * 255;
    const o2 = m[11] * 255;
    for (let i = 0; i < data.length; i += 4) {
        const r = c[data[i]!]!;
        const g = c[data[i + 1]!]!;
        const b = c[data[i + 2]!]!;
        // Uint8ClampedArray rounds and clamps by itself
        data[i] = m[0] * r + m[1] * g + m[2] * b + o0;
        data[i + 1] = m[4] * r + m[5] * g + m[6] * b + o1;
        data[i + 2] = m[8] * r + m[9] * g + m[10] * b + o2;
    }
}
