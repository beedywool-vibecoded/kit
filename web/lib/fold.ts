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
