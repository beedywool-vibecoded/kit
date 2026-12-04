// Draws an edit on a canvas: the picture turned, flipped, straightened and cropped
// (lib/editorGeometry.ts), its colours (lib/editorColor.ts), then the elements (lib/editorModel.ts)
// in list order, so effects read what is under them (a blur over a caption blurs the caption). The
// editor's preview (smaller) and the saved file (the picture's own size) come from the same code.
// Shared by Frames and Stash (MediaEditor).
//
// Effects (blur, pixelate, the blur brush) copy the part of the canvas under their box, change it,
// cut it to their shape with a mask, and lay it back. Blur uses the canvas `filter` where the
// browser has it, else a shrink-and-grow that softens as well. Text uses the app's font, stickers
// the self-hosted Material Symbols Rounded (both loaded first: `fontsReady`).
import { shapePath, type ShapeKind } from './shapes';
import { activeStickers, glyphOf } from './editorStickers';
import { iconOf } from './icons';
import { kt } from './kitText';
import { type Look } from './editorColor';
import { drawPicture } from './editorPicture';
import type { SaveAnswer, SaveJob } from './editorSave.worker';
export { drawPicture };
import { cropOf, workingSide, workingSize, type Geometry } from './editorGeometry';
import {
    brushPoints,
    captionHeight,
    captionPad,
    LINE,
    lightColor,
    wrapLines,
    type CaptionEl,
    type ColorKey,
    type El,
    type PenEl,
    type ShapeName,
    type Size,
    type StickerEl,
} from './editorModel';

export const TEXT_FONT = '"Google Sans Flex", "Google Sans", "Roboto Flex", system-ui, sans-serif';
export const ICON_FONT = '"Material Symbols Rounded"';
export const captionFont = (size: number) => `700 ${size}px ${TEXT_FONT}`;

const ROLE: Record<Exclude<ColorKey, 'white' | 'black'>, string> = {
    primary: '--primary',
    pc: '--pc',
    secondary: '--secondary',
    tertiary: '--tertiary',
    tc: '--tc',
    error: '--error',
};
/** A picture colour as CSS: white and black as they are, a role from the current theme. */
export function colorOf(key: ColorKey): string {
    // White and black are the picture's own ink, not interface colours
    if (key === 'white') return '#ffffff';
    if (key === 'black') return '#000000';
    const v =
        typeof document === 'undefined'
            ? ''
            : getComputedStyle(document.documentElement).getPropertyValue(ROLE[key]).trim();
    return v || (key === 'error' ? '#b3261e' : '#6750a4');
}

let fontsLoaded: Promise<void> | null = null;
/** The caption font and the icon font, ready for the canvas (it never waits for them itself). */
export function fontsReady(): Promise<void> {
    fontsLoaded ??= Promise.all([
        document.fonts.load(captionFont(32), 'Aa'),
        document.fonts.load(`32px ${ICON_FONT}`, 'favorite'),
    ])
        .then(() => undefined)
        .catch(() => undefined);
    return fontsLoaded;
}

const canFilter = (() => {
    try {
        const c = document.createElement('canvas').getContext('2d');
        return Boolean(c && 'filter' in c && ((c.filter = 'blur(2px)'), c.filter === 'blur(2px)'));
    } catch {
        return false;
    }
})();

export function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.ceil(w));
    c.height = Math.max(1, Math.ceil(h));
    return [c, c.getContext('2d')!];
}

/** Measuring text at a caption's font (layout, and the editor's box heights). */
let measurer: CanvasRenderingContext2D | null = null;
export function captionLines(e: Pick<CaptionEl, 'text' | 'size' | 'w' | 'style'>): string[] {
    measurer ??= canvas(1, 1)[1];
    measurer.font = captionFont(e.size);
    const pad = captionPad(e.style, e.size);
    return wrapLines(e.text, Math.max(e.size, e.w - 2 * pad.x), (s) => measurer!.measureText(s).width);
}
/** The height a caption's box needs for its text. */
export const fitCaption = (e: CaptionEl) => captionHeight(captionLines(e).length, e.style, e.size);

function shapeFill(g: CanvasRenderingContext2D, shape: ShapeName | 'rect' | 'ellipse', w: number, h: number) {
    g.beginPath();
    if (shape === 'rect') g.rect(-w / 2, -h / 2, w, h);
    else if (shape === 'ellipse') g.ellipse(0, 0, w / 2, h / 2, 0, 0, Math.PI * 2);
    else {
        g.save();
        g.scale(w, h);
        // shapePath's unit shape: centred, radius just under half (the lobes reach the edge)
        g.fill(new Path2D(shapePath(shape as ShapeKind, 0, 0, 0.46, 96)));
        g.restore();
        return;
    }
    g.fill();
}

function drawCaption(g: CanvasRenderingContext2D, e: CaptionEl) {
    const lines = captionLines(e);
    const pad = captionPad(e.style, e.size);
    const h = captionHeight(lines.length, e.style, e.size);
    const color = colorOf(e.color);
    if (e.style === 'bar') {
        g.fillStyle = 'rgba(0, 0, 0, 0.72)';
        g.fillRect(-e.w / 2, -h / 2, e.w, h);
    } else if (e.style === 'top') {
        g.fillStyle = lightColor(color) ? '#000000' : '#ffffff';
        g.fillRect(-e.w / 2, -h / 2, e.w, h);
    }
    g.font = captionFont(e.size);
    g.textBaseline = 'middle';
    g.textAlign = e.align;
    const x = e.align === 'left' ? -e.w / 2 + pad.x : e.align === 'right' ? e.w / 2 - pad.x : 0;
    const top = -h / 2 + pad.y;
    g.lineJoin = 'round';
    g.miterLimit = 2;
    lines.forEach((line, i) => {
        const y = top + (i + 0.5) * e.size * LINE;
        if (e.style === 'classic') {
            g.strokeStyle = lightColor(color) ? '#000000' : '#ffffff';
            g.lineWidth = e.size * 0.18;
            g.strokeText(line, x, y);
        } else if (e.style === 'plain') {
            g.shadowColor = 'rgba(0, 0, 0, 0.35)';
            g.shadowBlur = e.size * 0.12;
        }
        g.fillStyle = color;
        g.fillText(line, x, y);
        g.shadowColor = 'transparent';
    });
}

// The icon font's ligature for an icon name (the kit's registry: its names and the app's icons.ts)
export function ligature(name: string): string {
    const l = iconOf(name);
    return typeof l === 'string' ? l : '';
}
/** A theme colour behind a CSS expression (`cls`: a class giving it, like a tone), resolved now. */
const resolved = new Map<string, string>();
export function cssColor(cls: string, expr: string): string {
    const key = `${cls}|${expr}`;
    const hit = resolved.get(key);
    if (hit) return hit;
    if (typeof document === 'undefined') return '#808080';
    const el = document.createElement('span');
    el.className = cls;
    el.style.color = expr;
    el.style.display = 'none';
    document.body.append(el);
    const c = getComputedStyle(el).color || '#808080';
    el.remove();
    resolved.set(key, c);
    return c;
}
/** Theme colours change with the seed and the mode: read them again. */
export const forgetColors = () => resolved.clear();

/** A sticker: the app's art (lib/editorStickers.ts), or its glyph on its shape in its colour (the glyph
 *  then black or white), or bare with a thin contrasting edge. */
function drawSticker(g: CanvasRenderingContext2D, e: StickerEl) {
    const set = activeStickers();
    if (set?.art) return set.art.draw(g, e);
    const glyph = glyphOf(set, e.sticker);
    if (!glyph) return;
    const color = colorOf(e.color);
    const s = Math.min(e.w, e.h);
    let ink = color;
    if (e.backdrop !== 'none') {
        g.fillStyle = color;
        shapeFill(g, e.backdrop, e.w, e.h);
        ink = lightColor(color) ? '#000000' : '#ffffff';
    }
    g.font = `${s * (e.backdrop === 'none' ? 0.92 : 0.56)}px ${ICON_FONT}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    if (e.backdrop === 'none') {
        g.lineJoin = 'round';
        g.strokeStyle = lightColor(color) ? 'rgba(0, 0, 0, 0.6)' : 'rgba(255, 255, 255, 0.7)';
        g.lineWidth = s * 0.05;
        g.strokeText(glyph, 0, s * 0.02);
    }
    g.fillStyle = ink;
    g.fillText(glyph, 0, s * 0.02);
}

/** How see-through a highlighter's line is */
export const MARKER_ALPHA = 0.45;
function drawPen(g: CanvasRenderingContext2D, e: PenEl) {
    // The points are in the picture: undo the element's own transform first
    g.save();
    g.rotate((-e.rot * Math.PI) / 180);
    g.translate(-e.x, -e.y);
    const pts = brushPoints(e);
    g.strokeStyle = colorOf(e.color);
    g.lineWidth = e.radius * 2;
    // A highlighter: one see-through stroke (its own overlaps don't darken), square ends like a felt tip
    if (e.marker) g.globalAlpha *= MARKER_ALPHA;
    g.lineCap = e.marker ? 'square' : 'round';
    g.lineJoin = 'round';
    g.beginPath();
    pts.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)));
    if (pts.length === 1) g.lineTo(pts[0]!.x + 0.01, pts[0]!.y);
    g.stroke();
    g.restore();
}

function drawPaint(g: CanvasRenderingContext2D, e: El) {
    switch (e.kind) {
        case 'caption':
            return drawCaption(g, e);
        case 'bar':
            g.fillStyle = colorOf(e.color);
            g.fillRect(-e.w / 2, -e.h / 2, e.w, e.h);
            return;
        case 'shape':
            g.fillStyle = colorOf(e.color);
            return shapeFill(g, e.shape, e.w, e.h);
        case 'sticker':
            return drawSticker(g, e);
        case 'pen':
            return drawPen(g, e);
        case 'stamp': {
            const color = colorOf(e.color);
            const line = Math.max(1, e.h * 0.07);
            g.strokeStyle = color;
            g.fillStyle = color;
            g.lineWidth = line;
            g.beginPath();
            g.roundRect(-e.w / 2 + line / 2, -e.h / 2 + line / 2, e.w - line, e.h - line, e.h * 0.14);
            g.stroke();
            // The words fill the frame: as tall as fits, narrowed to its width
            let size = e.h * 0.56;
            g.font = `700 ${size}px ${TEXT_FONT}`;
            if ('letterSpacing' in g)
                (g as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = `${size * 0.08}px`;
            const wide = g.measureText(e.text).width;
            const room = e.w - e.h * 0.4;
            if (wide > room) {
                size *= room / wide;
                g.font = `700 ${size}px ${TEXT_FONT}`;
                if ('letterSpacing' in g)
                    (g as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = `${size * 0.08}px`;
            }
            g.textAlign = 'center';
            g.textBaseline = 'middle';
            g.fillText(e.text, 0, size * 0.04);
            return;
        }
    }
}

/** Draws an element's shape (its mask) in the current transform. */
function maskShape(g: CanvasRenderingContext2D, e: El) {
    g.fillStyle = '#000';
    g.strokeStyle = '#000';
    if (e.kind === 'brush') {
        const pts = brushPoints(e);
        g.lineCap = 'round';
        g.lineJoin = 'round';
        g.lineWidth = e.radius * 2;
        g.beginPath();
        pts.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)));
        if (pts.length === 1) g.lineTo(pts[0]!.x + 0.01, pts[0]!.y);
        g.stroke();
        return;
    }
    g.translate(e.x, e.y);
    g.rotate((e.rot * Math.PI) / 180);
    shapeFill(g, e.kind === 'blur' || e.kind === 'pixelate' ? e.shape : 'rect', e.w, e.h);
}

function drawEffect(g: CanvasRenderingContext2D, e: El, scale: number) {
    const out = g.canvas;
    const isBlur = e.kind === 'blur' || e.kind === 'brush';
    const radius = isBlur ? (e as { strength: number }).strength * scale : 0;
    const margin = Math.ceil(radius * 2.5);
    // The part of the canvas under the element (device pixels), and around it for the blur
    const pts = e.kind === 'brush' ? brushPoints(e) : null;
    let bx: number, by: number, bw: number, bh: number;
    if (pts) {
        const xs = pts.map((p) => p.x);
        const ys = pts.map((p) => p.y);
        const r = e.kind === 'brush' ? e.radius : 0;
        bx = (Math.min(...xs) - r) * scale;
        by = (Math.min(...ys) - r) * scale;
        bw = (Math.max(...xs) + r) * scale - bx;
        bh = (Math.max(...ys) + r) * scale - by;
    } else {
        const rad = (e.rot * Math.PI) / 180;
        const cw = Math.abs(Math.cos(rad));
        const sw = Math.abs(Math.sin(rad));
        bw = (e.w * cw + e.h * sw) * scale;
        bh = (e.w * sw + e.h * cw) * scale;
        bx = e.x * scale - bw / 2;
        by = e.y * scale - bh / 2;
    }
    const x0 = Math.max(0, Math.floor(bx));
    const y0 = Math.max(0, Math.floor(by));
    const x1 = Math.min(out.width, Math.ceil(bx + bw));
    const y1 = Math.min(out.height, Math.ceil(by + bh));
    if (x1 - x0 < 1 || y1 - y0 < 1) return;
    const w = x1 - x0;
    const h = y1 - y0;
    const [fx, fg] = canvas(w, h);
    if (isBlur && radius > 0.3) {
        // Read with a margin; past the canvas's edge the picture is stretched, so the blur never
        // fades to transparent there (which would let the sharp picture show through)
        const sx = Math.max(0, x0 - margin);
        const sy = Math.max(0, y0 - margin);
        const sw = Math.min(out.width, x1 + margin) - sx;
        const sh = Math.min(out.height, y1 + margin) - sy;
        const [pc, pg] = canvas(w + 2 * margin, h + 2 * margin);
        pg.drawImage(out, sx, sy, sw, sh, 0, 0, pc.width, pc.height);
        pg.drawImage(out, sx, sy, sw, sh, sx - (x0 - margin), sy - (y0 - margin), sw, sh);
        if (canFilter) {
            fg.filter = `blur(${radius}px)`;
            fg.drawImage(pc, -margin, -margin);
            fg.filter = 'none';
            // Twice over a strong blur: the shapes inside are gone, not just softened
            if (radius > 6) {
                const [tc, tg] = canvas(w, h);
                tg.filter = `blur(${radius * 0.5}px)`;
                tg.drawImage(fx, 0, 0);
                fg.clearRect(0, 0, w, h);
                fg.drawImage(tc, 0, 0);
            }
        } else {
            // Shrink, then grow smoothly: about the same softness, everywhere
            const k = Math.max(1, radius / 1.5);
            const [sc, sg] = canvas(pc.width / k, pc.height / k);
            sg.imageSmoothingQuality = 'high';
            sg.drawImage(pc, 0, 0, sc.width, sc.height);
            fg.imageSmoothingQuality = 'high';
            fg.drawImage(sc, 0, 0, sc.width, sc.height, -margin, -margin, pc.width, pc.height);
        }
    } else if (e.kind === 'pixelate') {
        // Blocks lined up on the picture's own grid, so moving the box doesn't make them swim
        const b = Math.max(1, e.block * scale);
        const gx = Math.floor(x0 / b) * b;
        const gy = Math.floor(y0 / b) * b;
        const cols = Math.ceil((x1 - gx) / b);
        const rows = Math.ceil((y1 - gy) / b);
        const [sc, sg] = canvas(cols, rows);
        sg.imageSmoothingQuality = 'high';
        sg.drawImage(out, gx, gy, cols * b, rows * b, 0, 0, cols, rows);
        fg.imageSmoothingEnabled = false;
        fg.drawImage(sc, 0, 0, cols, rows, gx - x0, gy - y0, cols * b, rows * b);
    } else {
        fg.drawImage(out, x0, y0, w, h, 0, 0, w, h);
    }
    // Cut to the element's shape
    const [mc, mg] = canvas(w, h);
    mg.setTransform(scale, 0, 0, scale, -x0, -y0);
    maskShape(mg, e);
    fg.globalCompositeOperation = 'destination-in';
    fg.drawImage(mc, 0, 0);
    g.save();
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.drawImage(fx, x0, y0);
    g.restore();
}

/**
 * The elements on `g`'s canvas, which already holds the picture: `scale` device pixels for one
 * frame pixel, `origin` the frame point at the canvas's top left (the crop's corner). Fonts must be
 * ready (`fontsReady`).
 */
export function drawElements(
    g: CanvasRenderingContext2D,
    els: readonly El[],
    scale: number,
    origin: { x: number; y: number } = { x: 0, y: 0 }
) {
    g.save();
    // Effects work in device pixels: move the elements rather than the canvas
    const shifted = origin.x || origin.y ? els.map((e) => shift(e, origin)) : els;
    g.setTransform(scale, 0, 0, scale, 0, 0);
    for (const e of shifted) {
        if (e.kind === 'blur' || e.kind === 'pixelate' || e.kind === 'brush') {
            drawEffect(g, e, scale);
            continue;
        }
        g.save();
        g.translate(e.x, e.y);
        g.rotate((e.rot * Math.PI) / 180);
        drawPaint(g, e);
        g.restore();
    }
    g.restore();
}
const shift = (e: El, o: { x: number; y: number }): El => ({ ...e, x: e.x - o.x, y: e.y - o.y });

/** Everything: the picture, then the elements, as the saved file holds them. */
export function renderEdit(
    g: CanvasRenderingContext2D,
    picture: CanvasImageSource,
    src: Size,
    st: { geometry: Geometry; look: Look; els: readonly El[] },
    scale: number,
    background = ''
) {
    drawPicture(g, picture, src, st.geometry, st.look, scale, background);
    const c = cropOf(src, st.geometry);
    drawElements(g, st.els, scale, { x: c.x, y: c.y });
}

// ---- The picture: loaded without tainting the canvas ----

export interface Loaded {
    image: ImageBitmap | HTMLImageElement;
    size: Size;
    mime: string;
}
function viaImage(src: string): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
        const im = new Image();
        im.decoding = 'async';
        im.onload = () => resolve(im);
        im.onerror = () => reject(new Error(kt('edDidntLoad')));
        im.src = src;
    });
}
/**
 * The picture behind an address, drawable on a canvas that can still be saved: this site's addresses
 * are fetched as they are, blob: and data: read as pictures, another site's only through the app's
 * `proxy` (Stash: e621's files through /api/e621/file; none: refused). It keeps its orientation
 * (`from-image`).
 */
export async function loadPicture(src: string, proxy?: (url: URL) => string | null): Promise<Loaded> {
    if (/^(blob|data):/i.test(src)) {
        const im = await viaImage(src);
        return {
            image: im,
            size: { w: im.naturalWidth, h: im.naturalHeight },
            mime: /^data:([^;,]+)/i.exec(src)?.[1] ?? 'image/jpeg',
        };
    }
    const u = new URL(src, location.href);
    let url = src;
    if (u.origin !== location.origin) {
        const via = proxy?.(u);
        if (!via) throw new Error(kt('edCantEdit'));
        url = via;
    }
    const res = await fetch(url, { credentials: 'same-origin' });
    if (!res.ok) {
        const j = (await res.json().catch(() => null)) as { detail?: string } | null;
        throw new Error(j?.detail ?? kt('edDidntLoad'));
    }
    const blob = await res.blob();
    const mime = (res.headers.get('content-type') ?? blob.type).split(';')[0]!.trim();
    if (!/^image\//i.test(mime)) throw new Error(kt('edOnlyPictures'));
    try {
        const bmp = await createImageBitmap(blob, { imageOrientation: 'from-image' });
        return { image: bmp, size: { w: bmp.width, h: bmp.height }, mime };
    } catch {
        // A format createImageBitmap refuses (some browsers and SVG): the <img> way
        const obj = URL.createObjectURL(blob);
        try {
            const im = await viaImage(obj);
            await im.decode().catch(() => undefined);
            return { image: im, size: { w: im.naturalWidth, h: im.naturalHeight }, mime };
        } finally {
            setTimeout(() => URL.revokeObjectURL(obj), 60_000);
        }
    }
}

/**
 * The photo shrunk once for the preview (lib/editorGeometry.ts workingSide: what this screen shows,
 * with room for a crop), so every redraw while editing reads a few megapixels, not the original's
 * dozens. Drawn at the original's size in its geometry (drawPicture stretches any picture to `src`).
 */
export async function workingCopy(loaded: Loaded): Promise<CanvasImageSource> {
    const side = workingSide({ w: window.innerWidth, h: window.innerHeight }, window.devicePixelRatio || 1);
    const t = workingSize(loaded.size, side);
    if (t.scale >= 1) return loaded.image;
    try {
        // Resized by the browser off the main thread
        return await createImageBitmap(loaded.image, { resizeWidth: t.w, resizeHeight: t.h, resizeQuality: 'high' });
    } catch {
        const [c, g] = canvas(t.w, t.h);
        g.imageSmoothingQuality = 'high';
        g.drawImage(loaded.image, 0, 0, t.w, t.h);
        return c;
    }
}

/** The picture drawn by the save worker (editorSave.worker.ts): the file itself, or the picture alone. */
async function inWorker(
    loaded: Loaded,
    st: { geometry: Geometry; look: Look },
    out: Size & { scale: number },
    background: string,
    encode: string | null
): Promise<{ blob?: Blob; bitmap?: ImageBitmap }> {
    if (typeof OffscreenCanvas === 'undefined' || typeof Worker === 'undefined') throw new Error('no worker');
    // A copy for the worker: the editor keeps its own (Save as copy, then more edits)
    const image = await createImageBitmap(loaded.image);
    const job: SaveJob = {
        image,
        src: loaded.size,
        // plain objects (the session's are Vue proxies, which can't be posted)
        geometry: JSON.parse(JSON.stringify(st.geometry)) as Geometry,
        look: JSON.parse(JSON.stringify(st.look)) as Look,
        out: { ...out },
        background,
        encode,
    };
    const w = new Worker(new URL('./editorSave.worker.ts', import.meta.url), { type: 'module' });
    try {
        const a = await new Promise<SaveAnswer>((resolve, reject) => {
            w.onmessage = (e: MessageEvent<SaveAnswer>) => resolve(e.data);
            w.onerror = (e) => reject(new Error(e.message || 'worker'));
            w.postMessage(job, [image]);
        });
        if ('error' in a) throw new Error(a.error);
        return a;
    } finally {
        w.terminate();
    }
}

const toBlob = (c: HTMLCanvasElement, type: string, q?: number) =>
    new Promise<Blob | null>((resolve) => c.toBlob(resolve, type, q));

/** The new picture as a file: rendered at `out` size, JPEG (or WebP for a picture with transparency) at 0.92. */
export async function exportPicture(
    loaded: Loaded,
    st: { geometry: Geometry; look: Look; els: readonly El[] },
    out: Size & { scale: number },
    type: string
): Promise<Blob> {
    await fontsReady();
    // JPEG holds no transparency: white under it rather than black
    const background = type === 'image/jpeg' ? '#ffffff' : '';
    let picture: ImageBitmap | null = null;
    try {
        const r = await inWorker(loaded, st, out, background, st.els.length ? null : type);
        if (r.blob) return r.blob;
        picture = r.bitmap ?? null;
    } catch {
        // No worker or no OffscreenCanvas here: drawn on this page, as before
    }
    const [c, g] = canvas(out.w, out.h);
    if (picture) {
        g.drawImage(picture, 0, 0);
        picture.close();
        const crop = cropOf(loaded.size, st.geometry);
        drawElements(g, st.els, out.scale, { x: crop.x, y: crop.y });
    } else renderEdit(g, loaded.image, loaded.size, st, out.scale, background);
    const blob = await toBlob(c, type, 0.92);
    if (blob) return blob;
    const png = await toBlob(c, 'image/png');
    if (!png) throw new Error(kt('edTooLarge'));
    return png;
}
