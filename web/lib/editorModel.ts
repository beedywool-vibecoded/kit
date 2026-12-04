// MediaEditor's elements: text, stickers, drawing and censoring laid over the picture. The stickers
// are the app's set (lib/editorStickers.ts: glyphs on an M3 shape, or the app's own art). Plain data
// and pure helpers only (box geometry,
// the element list, the undo stack, caption layout), tested without a browser; lib/editorRender.ts
// draws them, lib/editorGeometry.ts holds the crop, turns and flips.
//
// Every element is a box in FRAME pixels (the picture turned and flipped, before the crop, see
// editorGeometry.ts): its centre (x, y), its size (w, h) and a turn in degrees (rot), drawn in list
// order (the first at the back). Saving renders the same list at the picture's own resolution, so
// what the editor shows is what the new file holds.
import { apply, decompose, remap, type Geometry, type Mat } from './editorGeometry.ts';
import { NO_LOOK, type Look } from './editorColor.ts';

export type CaptionStyle = 'classic' | 'bar' | 'top' | 'plain';
export type Align = 'left' | 'center' | 'right';
/** Picture colours: white and black, and the theme's roles (resolved when drawing) */
export type ColorKey = 'white' | 'black' | 'primary' | 'pc' | 'secondary' | 'tertiary' | 'tc' | 'error';
/** Solid shapes: the plain ones and the M3 shapes of lib/shapes.ts */
export type ShapeName = 'rect' | 'ellipse' | 'cookie' | 'sunny' | 'flower' | 'burst' | 'clover';
export type AreaShape = 'rect' | 'ellipse';

export interface Box {
    x: number;
    y: number;
    w: number;
    h: number;
    /** degrees, clockwise */
    rot: number;
}
interface Base extends Box {
    id: number;
}
export interface CaptionEl extends Base {
    kind: 'caption';
    text: string;
    style: CaptionStyle;
    /** font size, picture pixels */
    size: number;
    align: Align;
    color: ColorKey;
}
export interface BlurEl extends Base {
    kind: 'blur';
    shape: AreaShape;
    /** blur radius, picture pixels */
    strength: number;
}
export interface PixelateEl extends Base {
    kind: 'pixelate';
    shape: AreaShape;
    /** block size, picture pixels */
    block: number;
}
export interface BarEl extends Base {
    kind: 'bar';
    color: ColorKey;
}
export interface ShapeEl extends Base {
    kind: 'shape';
    shape: ShapeName;
    color: ColorKey;
}
export interface StickerEl extends Base {
    kind: 'sticker';
    /** the sticker's id in the app's set (lib/editorStickers.ts) */
    sticker: string;
    /** a glyph sticker's colour and the shape behind it (an art sticker has its own and ignores them) */
    color: ColorKey;
    backdrop: ShapeName | 'none';
}
export interface StampEl extends Base {
    kind: 'stamp';
    text: string;
    color: ColorKey;
}
export interface BrushEl extends Base {
    kind: 'brush';
    /** the stroke, flat x, y pairs relative to the box: -0.5 … 0.5 of w and h (so moving, turning and
     *  resizing work like any box) */
    points: number[];
    /** half the stroke's width, picture pixels */
    radius: number;
    strength: number;
}
export interface PenEl extends Base {
    kind: 'pen';
    /** the line, flat x, y pairs relative to the box like a blur brush's */
    points: number[];
    /** half the line's width, picture pixels */
    radius: number;
    color: ColorKey;
    /** a highlighter: drawn see-through, with flat ends */
    marker?: boolean;
}
export type El = CaptionEl | BlurEl | PixelateEl | BarEl | ShapeEl | StickerEl | StampEl | BrushEl | PenEl;
export type Kind = El['kind'];
/** What the effect passes draw from the picture under them (the rest is painted) */
export const isEffect = (e: El): e is BlurEl | PixelateEl | BrushEl =>
    e.kind === 'blur' || e.kind === 'pixelate' || e.kind === 'brush';

export interface Pt {
    x: number;
    y: number;
}
export interface Size {
    w: number;
    h: number;
}

// ---- Geometry ----

const RAD = Math.PI / 180;
export function rotate(p: Pt, deg: number): Pt {
    const c = Math.cos(deg * RAD);
    const s = Math.sin(deg * RAD);
    return { x: p.x * c - p.y * s, y: p.x * s + p.y * c };
}
/** A picture point in the box's own frame (its centre at 0, 0, not turned). */
export function toLocal(p: Pt, b: Box): Pt {
    return rotate({ x: p.x - b.x, y: p.y - b.y }, -b.rot);
}
export function toPicture(p: Pt, b: Box): Pt {
    const r = rotate(p, b.rot);
    return { x: r.x + b.x, y: r.y + b.y };
}
/** Its four corners in the picture (top left, top right, bottom right, bottom left). */
export function corners(b: Box): Pt[] {
    const hw = b.w / 2;
    const hh = b.h / 2;
    return [
        { x: -hw, y: -hh },
        { x: hw, y: -hh },
        { x: hw, y: hh },
        { x: -hw, y: hh },
    ].map((p) => toPicture(p, b));
}
/** The upright rectangle holding the box (and `pad` around it). */
export function bounds(b: Box, pad = 0): { x: number; y: number; w: number; h: number } {
    const c = corners(b);
    const xs = c.map((p) => p.x);
    const ys = c.map((p) => p.y);
    const x = Math.min(...xs) - pad;
    const y = Math.min(...ys) - pad;
    return { x, y, w: Math.max(...xs) + pad - x, h: Math.max(...ys) + pad - y };
}
export function contains(b: Box, p: Pt, slack = 0): boolean {
    const l = toLocal(p, b);
    return Math.abs(l.x) <= b.w / 2 + slack && Math.abs(l.y) <= b.h / 2 + slack;
}
/** The topmost element under a point (the last drawn wins), or null. */
export function hitTest(els: readonly El[], p: Pt, slack = 0): El | null {
    for (let i = els.length - 1; i >= 0; i--) if (contains(els[i]!, p, slack)) return els[i]!;
    return null;
}

export const MIN_SIDE = 8;
/** Kinds whose shape keeps its proportions when resized (text, glyphs) */
export const keepsRatio = (k: Kind) => k === 'sticker' || k === 'stamp' || k === 'caption';

/**
 * Resizing by the corner handle: the centre stays, the box reaches the pointer. Kinds that keep their
 * proportions grow by the pointer's distance from the centre. Returns the scale for the kinds whose
 * contents follow (a caption's font size, a stroke's width).
 */
export function resizeTo(b: Box, pointer: Pt, keep: boolean, min = MIN_SIDE): { w: number; h: number; scale: number } {
    const l = toLocal(pointer, b);
    if (keep) {
        const was = Math.hypot(b.w / 2, b.h / 2) || 1;
        const s0 = Math.hypot(l.x, l.y) / was;
        const s = Math.max(s0, min / Math.max(1, Math.min(b.w, b.h)));
        return { w: b.w * s, h: b.h * s, scale: s };
    }
    const w = Math.max(min, 2 * Math.abs(l.x));
    const h = Math.max(min, 2 * Math.abs(l.y));
    return { w, h, scale: Math.sqrt((w * h) / Math.max(1, b.w * b.h)) };
}

/** The turn that points the box's top handle at the pointer, held at a quarter turn within `snap`°. */
export function angleTo(b: Pt, pointer: Pt, snap = 4): number {
    let a = Math.atan2(pointer.y - b.y, pointer.x - b.x) / RAD + 90;
    a = ((((a + 180) % 360) + 360) % 360) - 180;
    for (const q of [-180, -90, 0, 90, 180]) if (Math.abs(a - q) <= snap) a = q === -180 ? 180 : q;
    return Math.round(a * 10) / 10;
}

/** Two fingers: how far they moved together, how much they spread, how much they turned. */
export function pinch(a0: Pt, b0: Pt, a1: Pt, b1: Pt): { dx: number; dy: number; scale: number; turn: number } {
    const m0 = { x: (a0.x + b0.x) / 2, y: (a0.y + b0.y) / 2 };
    const m1 = { x: (a1.x + b1.x) / 2, y: (a1.y + b1.y) / 2 };
    const d0 = Math.hypot(b0.x - a0.x, b0.y - a0.y) || 1;
    const d1 = Math.hypot(b1.x - a1.x, b1.y - a1.y);
    let turn = (Math.atan2(b1.y - a1.y, b1.x - a1.x) - Math.atan2(b0.y - a0.y, b0.x - a0.x)) / RAD;
    if (turn > 180) turn -= 360;
    if (turn < -180) turn += 360;
    return { dx: m1.x - m0.x, dy: m1.y - m0.y, scale: d1 / d0, turn };
}

/** An element made `s` times larger around its centre, its contents with it. */
export function scaled<T extends El>(e: T, s: number): T {
    const out = { ...e, w: Math.max(MIN_SIDE, e.w * s), h: Math.max(MIN_SIDE, e.h * s) };
    if (out.kind === 'caption') out.size = clamp(out.size * s, 6, 2000);
    if (out.kind === 'brush' || out.kind === 'pen') out.radius = Math.max(1, out.radius * s);
    return out;
}

/** Zoom keeping the picture point under `at` (stage pixels) where it is. */
export function zoomAt(
    view: { k: number; ox: number; oy: number },
    at: Pt,
    k: number
): { k: number; ox: number; oy: number } {
    const px = (at.x - view.ox) / view.k;
    const py = (at.y - view.oy) / view.k;
    return { k, ox: at.x - px * k, oy: at.y - py * k };
}
/** The picture fitted in the stage with a margin, centred. */
export function fitView(pic: Size, stage: Size, margin = 16): { k: number; ox: number; oy: number } {
    const k = Math.max(0.01, Math.min((stage.w - 2 * margin) / pic.w, (stage.h - 2 * margin) / pic.h));
    return { k, ox: (stage.w - pic.w * k) / 2, oy: (stage.h - pic.h * k) / 2 };
}
/** Keeps at least `keep` stage pixels of the picture on screen. */
export function clampView(
    view: { k: number; ox: number; oy: number },
    pic: Size,
    stage: Size,
    keep = 80
): { k: number; ox: number; oy: number } {
    const w = pic.w * view.k;
    const h = pic.h * view.k;
    return { k: view.k, ox: clamp(view.ox, keep - w, stage.w - keep), oy: clamp(view.oy, keep - h, stage.h - keep) };
}

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

// ---- The list: order ----

export type Order = 'front' | 'forward' | 'backward' | 'back';
/** The list with one element moved in the drawing order (the last is in front). */
export function reorder<T extends { id: number }>(list: readonly T[], id: number, to: Order): T[] {
    const i = list.findIndex((e) => e.id === id);
    if (i < 0) return [...list];
    const out = [...list];
    const [it] = out.splice(i, 1);
    const j =
        to === 'front'
            ? out.length
            : to === 'back'
              ? 0
              : to === 'forward'
                ? Math.min(out.length, i + 1)
                : Math.max(0, i - 1);
    out.splice(j, 0, it!);
    return out;
}
export const update = <T extends { id: number }>(list: readonly T[], id: number, patch: Partial<T>): T[] =>
    list.map((e) => (e.id === id ? { ...e, ...patch } : e));
export const without = <T extends { id: number }>(list: readonly T[], id: number): T[] =>
    list.filter((e) => e.id !== id);
export const nextId = (list: readonly { id: number }[]) => list.reduce((m, e) => Math.max(m, e.id), 0) + 1;

// ---- Undo ----

/** Snapshots of the list: each finished change (a drag ended, a slider let go) is one step. */
export class UndoStack<T> {
    past: T[] = [];
    future: T[] = [];
    present: T;
    private limit: number;
    constructor(present: T, limit = 100) {
        this.present = present;
        this.limit = limit;
    }
    /** A new state (the redo steps are dropped); the same state again is no step. */
    push(next: T, same: (a: T, b: T) => boolean = (a, b) => JSON.stringify(a) === JSON.stringify(b)): boolean {
        if (same(next, this.present)) return false;
        this.past.push(this.present);
        if (this.past.length > this.limit) this.past.shift();
        this.present = next;
        this.future = [];
        return true;
    }
    undo(): T | null {
        const prev = this.past.pop();
        if (prev === undefined) return null;
        this.future.push(this.present);
        this.present = prev;
        return prev;
    }
    redo(): T | null {
        const next = this.future.pop();
        if (next === undefined) return null;
        this.past.push(this.present);
        this.present = next;
        return next;
    }
    get canUndo() {
        return this.past.length > 0;
    }
    get canRedo() {
        return this.future.length > 0;
    }
}

// ---- Captions ----

export const LINE = 1.2;
/** Inside a caption's box: room around the text, by style (a band and a panel need more) */
export function captionPad(style: CaptionStyle, size: number): { x: number; y: number } {
    if (style === 'bar' || style === 'top') return { x: size * 0.5, y: size * 0.35 };
    return { x: size * 0.15, y: size * 0.12 };
}
/**
 * The caption's lines: its own line breaks, then words wrapped to `max` (a word longer than a line
 * is cut where it must). `measure` gives a text's width at the caption's font.
 */
export function wrapLines(text: string, max: number, measure: (s: string) => number): string[] {
    const out: string[] = [];
    for (const para of text.split('\n')) {
        const words = para.split(/\s+/).filter(Boolean);
        if (!words.length) {
            out.push('');
            continue;
        }
        let line = '';
        for (let w of words) {
            const tryLine = line ? `${line} ${w}` : w;
            if (measure(tryLine) <= max) {
                line = tryLine;
                continue;
            }
            if (line) out.push(line);
            // A word wider than the line: cut it into pieces that fit
            while (measure(w) > max && w.length > 1) {
                let n = w.length - 1;
                while (n > 1 && measure(w.slice(0, n)) > max) n--;
                out.push(w.slice(0, n));
                w = w.slice(n);
            }
            line = w;
        }
        out.push(line);
    }
    return out;
}
/** A caption's height for its lines (the box grows and shrinks with the text). */
export function captionHeight(lines: number, style: CaptionStyle, size: number): number {
    return Math.max(1, lines) * size * LINE + 2 * captionPad(style, size).y;
}

/** Dark text wants a light panel and the other way round (a panel caption). */
export function lightColor(hex: string): boolean {
    const m = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i.exec(hex.trim());
    if (!m) return true;
    let h = m[1]!;
    if (h.length === 3) h = [...h].map((c) => c + c).join('');
    const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
    const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    return 0.2126 * lin(r!) + 0.7152 * lin(g!) + 0.0722 * lin(b!) > 0.36;
}

// ---- New elements ----

/** The last styles used, kept on this device (`<app id>.editor`) */
export interface EditorPrefs {
    captionStyle: CaptionStyle;
    captionColor: ColorKey;
    align: Align;
    /** a caption's size, as a share of the picture's shorter side */
    sizeShare: number;
    /** blur strength and pixel blocks, as shares of the shorter side */
    blurShare: number;
    blockShare: number;
    brushShare: number;
    penShare: number;
    penColor: ColorKey;
    markerShare: number;
    markerColor: ColorKey;
    /** the last sticker ('' : the set's first) */
    sticker: string;
    backdrop: ShapeName | 'none';
    stickerColor: ColorKey;
    shape: ShapeName;
    shapeColor: ColorKey;
}
export const DEFAULT_PREFS: EditorPrefs = {
    captionStyle: 'classic',
    captionColor: 'white',
    align: 'center',
    sizeShare: 0.07,
    blurShare: 0.025,
    blockShare: 0.03,
    brushShare: 0.04,
    penShare: 0.008,
    penColor: 'white',
    markerShare: 0.025,
    markerColor: 'pc',
    sticker: '',
    backdrop: 'cookie',
    stickerColor: 'primary',
    shape: 'ellipse',
    shapeColor: 'black',
};
/** Prefs read back from storage: anything missing or wrong falls back to the default. */
export function readPrefs(raw: unknown): EditorPrefs {
    const out = { ...DEFAULT_PREFS };
    if (!raw || typeof raw !== 'object') return out;
    const r = raw as Record<string, unknown>;
    for (const k of Object.keys(DEFAULT_PREFS) as (keyof EditorPrefs)[]) {
        const v = r[k];
        if (typeof v === typeof DEFAULT_PREFS[k] && (typeof v !== 'number' || (Number.isFinite(v) && v > 0 && v < 1)))
            (out as Record<string, unknown>)[k] = v;
    }
    return out;
}

export type NewKind = Exclude<Kind, 'brush' | 'pen'>;
/** A new element of a kind, in the middle of `at` (the part of the picture on screen). */
export function makeElement(
    kind: NewKind,
    id: number,
    pic: Size,
    at: Pt,
    prefs: EditorPrefs = DEFAULT_PREFS,
    captionStyle?: CaptionStyle,
    /** the words a new stamp and a new text start with (kitText's `edStampWords`, `edYourText`) */
    words: { stamp?: string; caption?: string } = {}
): El {
    const stamp = words.stamp ?? 'CENSORED';
    const short = Math.min(pic.w, pic.h);
    const base = { id, x: at.x, y: at.y, rot: 0 };
    switch (kind) {
        case 'caption': {
            const style = captionStyle ?? prefs.captionStyle;
            const size = Math.max(10, Math.round(short * prefs.sizeShare));
            // A band or a panel runs the picture's width; the top panel starts at the top
            const wide = style === 'bar' || style === 'top';
            const w = wide ? pic.w : Math.min(pic.w * 0.9, size * 12);
            const h = captionHeight(1, style, size);
            const y = style === 'top' ? h / 2 : style === 'bar' ? pic.h - h / 2 - pic.h * 0.04 : at.y;
            // A panel is light (dark text), a band dark (light text)
            const color: ColorKey =
                style === 'top'
                    ? 'black'
                    : style === 'bar' && prefs.captionColor === 'black'
                      ? 'white'
                      : prefs.captionColor;
            return {
                ...base,
                kind,
                x: wide ? pic.w / 2 : at.x,
                y,
                w,
                h,
                text: words.caption ?? 'Your text',
                style,
                size,
                align: prefs.align,
                color,
            };
        }
        case 'blur':
            return {
                ...base,
                kind,
                w: short * 0.3,
                h: short * 0.3,
                shape: 'ellipse',
                strength: Math.max(2, Math.round(short * prefs.blurShare)),
            };
        case 'pixelate':
            return {
                ...base,
                kind,
                w: short * 0.3,
                h: short * 0.3,
                shape: 'rect',
                block: Math.max(3, Math.round(short * prefs.blockShare)),
            };
        case 'bar':
            return { ...base, kind, w: short * 0.5, h: short * 0.09, color: 'black' };
        case 'shape':
            return { ...base, kind, w: short * 0.22, h: short * 0.22, shape: prefs.shape, color: prefs.shapeColor };
        case 'sticker':
            return {
                ...base,
                kind,
                w: short * 0.22,
                h: short * 0.22,
                rot: -6,
                sticker: prefs.sticker,
                color: prefs.stickerColor,
                backdrop: prefs.backdrop,
            };
        case 'stamp':
            // As wide as its words need: 0.6 of the shorter side for CENSORED, 0.8 for CONFIDENTIAL
            return {
                ...base,
                kind,
                w: short * Math.min(0.9, Math.max(0.4, 0.2 + 0.05 * stamp.length)),
                h: short * 0.15,
                rot: -12,
                text: stamp,
                color: 'error',
            };
    }
}

/** A freehand stroke (picture points) as a box with its points inside it. */
export function brushFrom(id: number, pts: readonly Pt[], radius: number, strength: number): BrushEl {
    return { ...strokeBox(pts, radius), id, kind: 'brush', strength };
}
/** A pen line (picture points), drawn in a colour; `marker`: the highlighter's see-through line. */
export function penFrom(id: number, pts: readonly Pt[], radius: number, color: ColorKey, marker = false): PenEl {
    const e: PenEl = { ...strokeBox(pts, radius), id, kind: 'pen', color };
    if (marker) e.marker = true;
    return e;
}
function strokeBox(pts: readonly Pt[], radius: number): Box & { points: number[]; radius: number } {
    const xs = pts.map((p) => p.x);
    const ys = pts.map((p) => p.y);
    const x0 = Math.min(...xs);
    const y0 = Math.min(...ys);
    const w = Math.max(1, Math.max(...xs) - x0);
    const h = Math.max(1, Math.max(...ys) - y0);
    const cx = x0 + w / 2;
    const cy = y0 + h / 2;
    const points: number[] = [];
    for (const p of pts) points.push((p.x - cx) / w, (p.y - cy) / h);
    // The box holds the whole stroke, its width included
    const W = w + 2 * radius;
    const H = h + 2 * radius;
    return {
        x: cx,
        y: cy,
        w: W,
        h: H,
        rot: 0,
        points: points.map((v, i) => (i % 2 ? (v * h) / H : (v * w) / W)),
        radius,
    };
}
/** The stroke's points in the picture. */
export function brushPoints(e: BrushEl | PenEl): Pt[] {
    const out: Pt[] = [];
    for (let i = 0; i + 1 < e.points.length; i += 2)
        out.push(toPicture({ x: e.points[i]! * e.w, y: e.points[i + 1]! * e.h }, e));
    return out;
}
/** Drops points closer than `min` to the last kept one (a slow finger leaves hundreds). */
export function thin(pts: readonly Pt[], min: number): Pt[] {
    const out: Pt[] = [];
    for (const p of pts) {
        const l = out[out.length - 1];
        if (!l || Math.hypot(p.x - l.x, p.y - l.y) >= min) out.push(p);
    }
    const last = pts[pts.length - 1];
    if (last && out[out.length - 1] !== last && out.length > 0) out.push(last);
    return out;
}

// ---- Output ----

/** The largest canvas browsers draw reliably: sides up to 16384, 120 million pixels */
export const MAX_SIDE = 16384;
export const MAX_AREA = 120_000_000;
/** The output's size: the picture's own, made smaller only past what a canvas can hold. */
export function limitSize(pic: Size): Size & { scale: number } {
    let s = Math.min(1, MAX_SIDE / pic.w, MAX_SIDE / pic.h);
    if (pic.w * pic.h * s * s > MAX_AREA) s = Math.sqrt(MAX_AREA / (pic.w * pic.h));
    return { w: Math.max(1, Math.round(pic.w * s)), h: Math.max(1, Math.round(pic.h * s)), scale: s };
}
/** The new file's type: JPEG, or WebP for a picture that may hold transparency. */
export const outputType = (mime: string) => (/png|webp|gif|avif/i.test(mime) ? 'image/webp' : 'image/jpeg');
/** "Beach.jpg" → "Beach (edited).jpg", with the extension of the type made (`untitled` without a name). */
export function editedName(name: string, type: string, untitled = 'Picture'): string {
    const ext = type === 'image/webp' ? 'webp' : type === 'image/png' ? 'png' : 'jpg';
    const stem =
        (name || untitled)
            .replace(/\.[a-z0-9]{2,5}$/i, '')
            .replace(/ \(edited\)$/, '')
            .trim() || untitled;
    return `${stem.slice(0, 120)} (edited).${ext}`;
}

// ---- The whole edit: one undo step holds all of it ----

export interface EditState {
    geometry: Geometry;
    look: Look;
    els: El[];
}
export const freshState = (geometry: Geometry): EditState => ({
    geometry,
    look: JSON.parse(JSON.stringify(NO_LOOK)) as Look,
    els: [],
});

/** An element carried by a change of the frame (a turn, a flip, straightening): it stays on the
 *  same part of the picture. A mirror keeps text readable; a drawn line mirrors with the picture. */
export function mapElement<T extends El>(e: T, m: Mat): T {
    const { turn, scale, mirror } = decompose(m);
    const c = apply(m, e);
    const moved = { ...e, x: c.x, y: c.y, rot: Math.round(((mirror ? turn - e.rot : turn + e.rot) % 360) * 10) / 10 };
    const out = Math.abs(scale - 1) > 1e-6 ? scaled(moved, scale) : moved;
    if (mirror && (out.kind === 'pen' || out.kind === 'brush'))
        (out as PenEl).points = out.points.map((v, i) => (i % 2 ? -v : v));
    return out;
}
/** Every element after the frame changed from `from` to `to` (source picture `src`). */
export function mapElements(els: readonly El[], src: Size, from: Geometry, to: Geometry): El[] {
    const m = remap(src, from, to);
    return els.map((e) => mapElement(e, m));
}
