// The editor's geometry: quarter turns, flips, straightening and the crop, as plain maths shared by
// the picture editor (canvas transforms) and the server's video editing (the same definition turned
// into ffmpeg filters, server/src/edit/video.ts). Keep both in step.
//
// A source picture W × H is first turned by rot90 quarter turns clockwise (the "frame" is then W × H,
// or H × W), then flipped (in the turned orientation), then scaled by `coverScale` and turned by
// `angle` degrees clockwise about the frame's centre: the straightened picture always covers the
// frame, so no empty corner shows. The crop is a rectangle of the frame (null: all of it).
// Elements laid over the picture (text, stickers, drawing) live in frame pixels too; changing the
// turn or a flip moves them with the picture (`remap`).

export interface Size {
    w: number;
    h: number;
}
export interface Rect {
    x: number;
    y: number;
    w: number;
    h: number;
}
export interface Geometry {
    rot90: 0 | 1 | 2 | 3;
    flipH: boolean;
    flipV: boolean;
    /** straightening, degrees clockwise, -45 to 45 */
    angle: number;
    /** frame pixels; null: the whole frame */
    crop: Rect | null;
}
export const NO_GEOMETRY: Geometry = { rot90: 0, flipH: false, flipV: false, angle: 0, crop: null };
export const MAX_ANGLE = 45;

/** A 2D affine matrix in canvas order: x' = a·x + c·y + e, y' = b·x + d·y + f */
export type Mat = [number, number, number, number, number, number];
export const ID: Mat = [1, 0, 0, 1, 0, 0];

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const RAD = Math.PI / 180;

export function multiply(m: Mat, n: Mat): Mat {
    // m · n: n applies first
    return [
        m[0] * n[0] + m[2] * n[1],
        m[1] * n[0] + m[3] * n[1],
        m[0] * n[2] + m[2] * n[3],
        m[1] * n[2] + m[3] * n[3],
        m[0] * n[4] + m[2] * n[5] + m[4],
        m[1] * n[4] + m[3] * n[5] + m[5],
    ];
}
export function invert(m: Mat): Mat {
    const det = m[0] * m[3] - m[1] * m[2] || 1e-12;
    return [
        m[3] / det,
        -m[1] / det,
        -m[2] / det,
        m[0] / det,
        (m[2] * m[5] - m[3] * m[4]) / det,
        (m[1] * m[4] - m[0] * m[5]) / det,
    ];
}
export const apply = (m: Mat, p: { x: number; y: number }) => ({
    x: m[0] * p.x + m[2] * p.y + m[4],
    y: m[1] * p.x + m[3] * p.y + m[5],
});
const translate = (x: number, y: number): Mat => [1, 0, 0, 1, x, y];
const scale = (sx: number, sy = sx): Mat => [sx, 0, 0, sy, 0, 0];
const rotate = (deg: number): Mat => {
    const c = Math.cos(deg * RAD);
    const s = Math.sin(deg * RAD);
    return [c, s, -s, c, 0, 0];
};
const chain = (...ms: Mat[]) => ms.reduce((acc, m) => multiply(acc, m), ID);

export const frameSize = (src: Size, rot90: number): Size => (rot90 % 2 ? { w: src.h, h: src.w } : { ...src });

/** How much larger the straightened picture is drawn so it covers the frame. */
export function coverScale(frame: Size, angle: number): number {
    const a = Math.abs(angle) * RAD;
    const c = Math.cos(a);
    const s = Math.sin(a);
    return Math.max((frame.w * c + frame.h * s) / frame.w, (frame.w * s + frame.h * c) / frame.h);
}

/** Source pixels → frame pixels. */
export function frameMatrix(src: Size, g: Geometry): Mat {
    const f = frameSize(src, g.rot90);
    return chain(
        translate(f.w / 2, f.h / 2),
        rotate(g.angle),
        scale(coverScale(f, g.angle)),
        scale(g.flipH ? -1 : 1, g.flipV ? -1 : 1),
        rotate(g.rot90 * 90),
        translate(-src.w / 2, -src.h / 2)
    );
}
/** The crop in use: the whole frame when none. */
export const cropOf = (src: Size, g: Geometry): Rect => g.crop ?? { x: 0, y: 0, ...frameSize(src, g.rot90) };
/** Source pixels → output pixels (the crop's top left at 0, 0). */
export function outputMatrix(src: Size, g: Geometry): Mat {
    const c = cropOf(src, g);
    return multiply(translate(-c.x, -c.y), frameMatrix(src, g));
}
/** The output's size in pixels (whole pixels, at least 1). */
export function outputSize(src: Size, g: Geometry): Size {
    const c = cropOf(src, g);
    return { w: Math.max(1, Math.round(c.w)), h: Math.max(1, Math.round(c.h)) };
}

export const isPlainGeometry = (src: Size, g: Geometry) =>
    g.rot90 === 0 && !g.flipH && !g.flipV && !g.angle && isWhole(src, g);
function isWhole(src: Size, g: Geometry) {
    if (!g.crop) return true;
    const f = frameSize(src, g.rot90);
    return g.crop.x <= 0.5 && g.crop.y <= 0.5 && g.crop.w >= f.w - 1 && g.crop.h >= f.h - 1;
}

// ---- Changes made on screen, in the shown orientation ----

/** A quarter turn of what shows: right (1, clockwise) or left (-1). The crop turns with it. */
export function turn(src: Size, g: Geometry, dir: 1 | -1): Geometry {
    const f = frameSize(src, g.rot90);
    // Past one flip, a turn of the picture is the other way round in source terms
    const oneFlip = g.flipH !== g.flipV;
    const rot90 = ((((g.rot90 + (oneFlip ? -dir : dir)) % 4) + 4) % 4) as Geometry['rot90'];
    let crop: Rect | null = null;
    if (g.crop) {
        const c = g.crop;
        crop =
            dir === 1
                ? { x: f.h - (c.y + c.h), y: c.x, w: c.h, h: c.w }
                : { x: c.y, y: f.w - (c.x + c.w), w: c.h, h: c.w };
    }
    return { ...g, rot90, crop };
}
/** A mirror of what shows, sideways ('h') or upside down ('v'). The crop and the angle mirror too. */
export function flip(src: Size, g: Geometry, axis: 'h' | 'v'): Geometry {
    const f = frameSize(src, g.rot90);
    const c = g.crop;
    return {
        ...g,
        flipH: axis === 'h' ? !g.flipH : g.flipH,
        flipV: axis === 'v' ? !g.flipV : g.flipV,
        angle: g.angle ? -g.angle : 0,
        crop: !c ? null : axis === 'h' ? { ...c, x: f.w - (c.x + c.w) } : { ...c, y: f.h - (c.y + c.h) },
    };
}
export const straighten = (g: Geometry, angle: number): Geometry => ({
    ...g,
    angle: Math.round(clamp(angle, -MAX_ANGLE, MAX_ANGLE) * 10) / 10,
});

/** Frame pixels before → frame pixels after a change (elements follow the picture). */
export const remap = (src: Size, from: Geometry, to: Geometry): Mat =>
    multiply(frameMatrix(src, to), invert(frameMatrix(src, from)));
/** What a matrix does to a turned box: its turn in degrees, its scale, and whether it mirrors. */
export function decompose(m: Mat): { turn: number; scale: number; mirror: boolean } {
    const det = m[0] * m[3] - m[1] * m[2];
    return { turn: Math.atan2(m[1], m[0]) / RAD, scale: Math.sqrt(Math.abs(det)), mirror: det < 0 };
}

// ---- The crop ----

export interface Ratio {
    id: string;
    label: string;
    /** width / height; null: free; 0: the picture's own */
    value: number | null;
}
export const RATIOS: Ratio[] = [
    { id: 'free', label: 'Free', value: null },
    { id: 'original', label: 'Original', value: 0 },
    { id: '1:1', label: 'Square', value: 1 },
    { id: '4:3', label: '4:3', value: 4 / 3 },
    { id: '3:4', label: '3:4', value: 3 / 4 },
    { id: '16:9', label: '16:9', value: 16 / 9 },
    { id: '9:16', label: '9:16', value: 9 / 16 },
];
/** A ratio's width / height in this frame (the picture's own for "original"), null: free. */
export const ratioValue = (r: Ratio, frame: Size) => (r.value === 0 ? frame.w / frame.h : r.value);

/** The largest crop of a ratio, centred on `around` (the frame's centre by default), inside the frame. */
export function fitRatio(frame: Size, ratio: number, around?: Rect): Rect {
    let w = frame.w;
    let h = w / ratio;
    if (h > frame.h) {
        h = frame.h;
        w = h * ratio;
    }
    const cx = around ? around.x + around.w / 2 : frame.w / 2;
    const cy = around ? around.y + around.h / 2 : frame.h / 2;
    return { x: clamp(cx - w / 2, 0, frame.w - w), y: clamp(cy - h / 2, 0, frame.h - h), w, h };
}

export type Handle = 'move' | 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';
/**
 * The crop after dragging one of its handles by (dx, dy) frame pixels from `start`: it stays in the
 * frame, at least `min` a side, at `ratio` (width / height) when one is set. Corners keep the
 * opposite corner where it is; edges keep the opposite edge (and with a ratio, the middle).
 */
export function dragCrop(
    start: Rect,
    handle: Handle,
    dx: number,
    dy: number,
    frame: Size,
    ratio: number | null,
    min = 32
): Rect {
    if (handle === 'move')
        return {
            ...start,
            x: clamp(start.x + dx, 0, frame.w - start.w),
            y: clamp(start.y + dy, 0, frame.h - start.h),
        };
    let l = start.x;
    let t = start.y;
    let r = start.x + start.w;
    let b = start.y + start.h;
    if (handle.includes('w')) l = clamp(l + dx, 0, r - min);
    if (handle.includes('e')) r = clamp(r + dx, l + min, frame.w);
    if (handle.includes('n')) t = clamp(t + dy, 0, b - min);
    if (handle.includes('s')) b = clamp(b + dy, t + min, frame.h);
    if (!ratio) return { x: l, y: t, w: r - l, h: b - t };

    // With a ratio: the side the pointer moved most leads, the other follows, inside the frame
    let w = r - l;
    let h = b - t;
    const corner = handle.length === 2;
    if (corner) {
        if (w / h > ratio) w = h * ratio;
        else h = w / ratio;
        // Room left from the fixed corner
        const roomW = handle.includes('w') ? start.x + start.w : frame.w - start.x;
        const roomH = handle.includes('n') ? start.y + start.h : frame.h - start.y;
        const k = Math.min(1, roomW / w, roomH / h);
        w *= k;
        h *= k;
        const x = handle.includes('w') ? start.x + start.w - w : start.x;
        const y = handle.includes('n') ? start.y + start.h - h : start.y;
        return { x, y, w, h };
    }
    if (handle === 'e' || handle === 'w') {
        h = w / ratio;
        const cy = start.y + start.h / 2;
        const maxH = 2 * Math.min(cy, frame.h - cy);
        if (h > maxH) {
            h = maxH;
            w = h * ratio;
        }
        const x = handle === 'w' ? start.x + start.w - w : start.x;
        return { x, y: cy - h / 2, w, h };
    }
    w = h * ratio;
    const cx = start.x + start.w / 2;
    const maxW = 2 * Math.min(cx, frame.w - cx);
    if (w > maxW) {
        w = maxW;
        h = w / ratio;
    }
    const y = handle === 'n' ? start.y + start.h - h : start.y;
    return { x: cx - w / 2, y, w, h };
}

/** A crop from anywhere (saved, sent): inside the frame, at least 1 pixel; null when it is all of it. */
export function cleanCrop(c: Rect | null, frame: Size): Rect | null {
    if (!c) return null;
    const x = clamp(c.x, 0, frame.w - 1);
    const y = clamp(c.y, 0, frame.h - 1);
    const w = clamp(c.w, 1, frame.w - x);
    const h = clamp(c.h, 1, frame.h - y);
    if (x <= 0.5 && y <= 0.5 && w >= frame.w - 1 && h >= frame.h - 1) return null;
    return { x, y, w, h };
}

// ---- The preview's sizes ----

/**
 * The long side of the preview's working copy (the photo shrunk once, drawn instead of the original
 * while editing): what the largest picture the stage shows needs at this device pixel ratio, with room
 * for a crop to enlarge it (× 1.5), in steps of 256 px, between 1536 and 4096 px (what any phone's GPU
 * takes as a texture). The original is only drawn again to save.
 */
export function workingSide(stage: Size, dpr: number): number {
    const need = Math.max(stage.w, stage.h) * Math.max(1, dpr) * 1.5;
    return clamp(Math.ceil(need / 256) * 256, 1536, 4096);
}
/** The working copy's size: the source shrunk to `side` on its long side, never enlarged. */
export function workingSize(src: Size, side: number): Size & { scale: number } {
    const scale = Math.min(1, side / Math.max(src.w, src.h));
    return { w: Math.max(1, Math.round(src.w * scale)), h: Math.max(1, Math.round(src.h * scale)), scale };
}
/**
 * Preview canvas pixels per picture pixel: the fitted size on screen × the device pixel ratio, rounded
 * up to an eighth of an octave (so the controls' sheet gliding to a new height doesn't resize the canvas
 * every frame), at most `cap` pixels a side.
 */
export function previewScale(fitK: number, dpr: number, pic: Size, cap = 4096): number {
    const raw = Math.max(1e-4, fitK * Math.max(1, dpr));
    const stepped = 2 ** (Math.ceil(Math.log2(raw) * 8 - 1e-9) / 8);
    return Math.min(stepped, cap / Math.max(pic.w, pic.h));
}
