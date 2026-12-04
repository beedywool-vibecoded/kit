// A foldable screen half open (book posture, vertical hinge): the browser exposes two segments
// (Viewport Segments API, Chrome on Android). Pages use them to put the form on one side and the
// results on the other, with nothing over the hinge.
import { onBeforeUnmount, onMounted, ref, type Ref } from 'vue';

export interface Seg {
    x: number;
    width: number;
}
type ViewportWithSegments = { segments?: { x: number; width: number }[] | null };

function read(): [Seg, Seg] | null {
    const segs = (window as unknown as { viewport?: ViewportWithSegments }).viewport?.segments;
    if (!segs || segs.length !== 2) return null;
    const [a, b] = segs as [Seg, Seg];
    // Two segments side by side only (book posture); tabletop (one above the other): nothing
    return b.x > a.x
        ? [
              { x: a.x, width: a.width },
              { x: b.x, width: b.width },
          ]
        : null;
}

// Left and right segments, kept up to date as the device folds or unfolds (null: one screen)
export function useBookPosture(): Ref<[Seg, Seg] | null> {
    const segs = ref<[Seg, Seg] | null>(null);
    const update = () => (segs.value = read());
    onMounted(() => {
        update();
        window.addEventListener('resize', update);
    });
    onBeforeUnmount(() => window.removeEventListener('resize', update));
    return segs;
}

/** Style of a split page: left pane up to the hinge, the gap over it. */
export function splitStyle(segs: [Seg, Seg] | null, page: HTMLElement | undefined): Record<string, string> | undefined {
    if (!segs || !page) return undefined;
    const left = page.getBoundingClientRect().left;
    const hingeEnd = segs[0].x + segs[0].width;
    return { '--pane-l': `${Math.max(240, hingeEnd - left - 16)}px`, '--pane-gap': `${segs[1].x - hingeEnd + 32}px` };
}

/** Two screen segments of a folding device, either way: `x` side by side (book posture, the hinge
 *  upright), `y` one above the other (tabletop). The rectangles are in CSS pixels of the viewport. */
export interface Fold {
    dir: 'x' | 'y';
    a: DOMRectReadOnly;
    b: DOMRectReadOnly;
}
type SegmentsViewport = { segments?: readonly DOMRectReadOnly[] | null };

/** The fold now, or null (one screen, or a browser without the Viewport Segments API) */
export function readFold(): Fold | null {
    if (typeof window === 'undefined') return null;
    const segs = (window as unknown as { viewport?: SegmentsViewport }).viewport?.segments;
    if (!segs || segs.length !== 2) return null;
    const [a, b] = segs as [DOMRectReadOnly, DOMRectReadOnly];
    if (b.x >= a.x + a.width) return { dir: 'x', a, b };
    if (b.y >= a.y + a.height) return { dir: 'y', a, b };
    return null;
}

/** CSS variables putting a split on the hinge: `--fold-a` where the first segment ends, `--fold-b`
 *  where the second starts (px along the fold's direction), for a layout to size its two sides. */
export function foldVars(f: Fold | null): Record<string, string> {
    if (!f) return {};
    const end = f.dir === 'x' ? f.a.x + f.a.width : f.a.y + f.a.height;
    const start = f.dir === 'x' ? f.b.x : f.b.y;
    return { '--fold-a': `${Math.round(end)}px`, '--fold-b': `${Math.round(start)}px` };
}
