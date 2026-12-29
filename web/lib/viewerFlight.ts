// The viewer opening from a grid's tile and closing back into it (MediaViewer): the tile's thumbnail,
// already loaded, flies between the tile and the picture's place, its window going from the tile's
// (rounded corners and all) to the picture's shape. One element, moved and scaled evenly, sampled along
// a spring; the full picture takes over once it has landed. The tile is found by its thumbnail's address (the viewer's `poster`), so no grid
// needs to know about it.

export interface Box {
    x: number;
    y: number;
    w: number;
    h: number;
}
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const lerpBox = (a: Box, b: Box, t: number): Box => ({
    x: lerp(a.x, b.x, t),
    y: lerp(a.y, b.y, t),
    w: lerp(a.w, b.w, t),
    h: lerp(a.h, b.h, t),
});
export const boxOf = (r: DOMRectReadOnly): Box => ({ x: r.left, y: r.top, w: r.width, h: r.height });

/** A picture of `ratio` (width / height) fitted inside `b`, centred. */
export function contain(b: Box, ratio: number): Box {
    const w = Math.min(b.w, b.h * ratio);
    const h = w / ratio;
    return { x: b.x + (b.w - w) / 2, y: b.y + (b.h - h) / 2, w, h };
}
/** A picture of `ratio` covering `b` (what a tile with object-fit: cover shows of it), centred. */
export function cover(b: Box, ratio: number): Box {
    const w = Math.max(b.w, b.h * ratio);
    const h = w / ratio;
    return { x: b.x + (b.w - w) / 2, y: b.y + (b.h - h) / 2, w, h };
}

/**
 * Keyframes for the flight, for one element laid out at `to` (its size, transform origin at its top
 * left) and holding the whole picture: it moves and scales evenly on both axes, so the picture is never
 * squashed, while a rounded window over it opens from the tile (`fromClip`, corners of `radius` px) to
 * the picture's whole shape. `fromPic` is where the whole picture would stand behind the tile.
 * `progress` holds p for evenly spaced moments (0 → 1 opening, 1 → 0 closing).
 */
export function flightFrames(fromClip: Box, fromPic: Box, to: Box, progress: number[], radius = 0): Keyframe[] {
    const n = progress.length - 1;
    return progress.map((p, i) => {
        const c = lerpBox(fromClip, to, p);
        const im = lerpBox(fromPic, to, p);
        const k = im.w / to.w || 1e-3;
        // In the element's own pixels (before its scale)
        const inset = [c.y - im.y, im.x + im.w - c.x - c.w, im.y + im.h - c.y - c.h, c.x - im.x]
            .map((v) => `${Math.max(0, v / k).toFixed(2)}px`)
            .join(' ');
        return {
            transform: `translate(${im.x - to.x}px, ${im.y - to.y}px) scale(${k})`,
            clipPath: `inset(${inset} round ${((radius * (1 - p)) / k).toFixed(2)}px)`,
            offset: n ? i / n : 1,
        };
    });
}

/** The corners a tile shows: its picture's own, or those of the frame around it that cuts it. */
export function tileRadius(img: HTMLElement): number {
    const r = img.getBoundingClientRect();
    let radius = 0;
    let e: HTMLElement | null = img;
    for (let up = 0; e && up < 4; up++, e = e.parentElement) {
        const b = e.getBoundingClientRect();
        // A larger box (the card, the grid) rounds itself, not the tile
        if (Math.abs(b.width - r.width) > 4 || Math.abs(b.height - r.height) > 4) break;
        const own = getComputedStyle(e).borderTopLeftRadius;
        const px = own.includes('%') ? (parseFloat(own) / 100) * b.width : parseFloat(own);
        radius = Math.max(radius, Math.min(px || 0, b.width / 2, b.height / 2));
    }
    return radius;
}

const onScreen = (r: DOMRect) =>
    r.width > 4 && r.height > 4 && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth;

/**
 * The grid tile showing `poster` (its loaded thumbnail), outside `except` (the viewer): one on screen,
 * else (with `bring`) one in the page scrolled into view under the viewer, else none.
 */
export function findTile(poster: string | undefined, except: Element, bring = false): HTMLImageElement | null {
    if (!poster) return null;
    let off: HTMLImageElement | null = null;
    for (const img of document.querySelectorAll<HTMLImageElement>(`img[src="${CSS.escape(poster)}"]`)) {
        if (except.contains(img) || !img.complete || !img.naturalWidth) continue;
        if (onScreen(img.getBoundingClientRect())) return img;
        off ??= img;
    }
    if (!off || !bring) return null;
    // Under the viewer, out of sight: the page moves so the tile is there to land on
    off.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
    return onScreen(off.getBoundingClientRect()) ? off : null;
}
