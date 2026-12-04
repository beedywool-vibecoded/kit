// The viewer opening from a grid's tile and closing back into it (MediaViewer): the tile's thumbnail,
// already loaded, flies between the tile and the picture's place, its clip going from the tile's square
// to the picture's shape. Transforms only, sampled along a spring (two nested boxes: the clip scaled,
// the picture inside counter-scaled, so it keeps its shape all the way); the full picture takes over
// once it has landed. The tile is found by its thumbnail's address (the viewer's `poster`), so no grid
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

const tf = (x: number, y: number, sx: number, sy: number) => `translate(${x}px, ${y}px) scale(${sx}, ${sy})`;

/**
 * Keyframes for the flight. The clip is laid out at `to` (position fixed, `to`'s size, transform
 * origin at its top left) and the picture inside it fills it; at progress p the clip shows the box
 * between `fromClip` and `to`, the picture the box between `fromPic` and `to`. `progress` holds p for
 * evenly spaced moments (0 → 1 opening, 1 → 0 closing).
 */
export function flightFrames(fromClip: Box, fromPic: Box, to: Box, progress: number[]) {
    const clip: Keyframe[] = [];
    const pic: Keyframe[] = [];
    const n = progress.length - 1;
    progress.forEach((p, i) => {
        const c = lerpBox(fromClip, to, p);
        const im = lerpBox(fromPic, to, p);
        const sx = c.w / to.w || 1e-3;
        const sy = c.h / to.h || 1e-3;
        const offset = n ? i / n : 1;
        clip.push({ transform: tf(c.x - to.x, c.y - to.y, sx, sy), offset });
        // In the clip's own pixels (before its scale)
        pic.push({
            transform: tf((im.x - c.x) / sx, (im.y - c.y) / sy, im.w / sx / to.w, im.h / sy / to.h),
            offset,
        });
    });
    return { clip, pic };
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
