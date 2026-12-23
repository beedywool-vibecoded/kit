// The one pill of a floating row (AppShell's `floating-bar`, the edge-to-edge editor's tabs): only the
// chosen item shows its label, on a filled pill. Choosing another glides the pill there, and the items
// that gave or took the label's room slide to their new place (FLIP): positions only, no width is ever
// animated. The pill is one element over the whole row, cut to the chosen item with a clip-path, so its
// round ends keep their shape on the way.
import { nextTick, onBeforeUnmount, onMounted, watch, type Ref } from 'vue';
import { animate, reducedMotion } from './motion';

/**
 * `row`: the row, positioned; `ind`: the pill's layer, `position: absolute; inset: 0` in it; `items` and
 * `active`: selectors in the row; `key`: changes with the choice (or with anything that moves the items).
 */
export function usePillGlide(
    row: Ref<HTMLElement | undefined>,
    ind: Ref<HTMLElement | undefined>,
    sel: { items: string; active: string; on: () => boolean },
    key: () => unknown
) {
    const places = new Map<Element, number>();
    let clip = '';
    let ro: ResizeObserver | null = null;

    /** The items' left edges and the pill's cut, as laid out (running animations left out) */
    function read() {
        const r = row.value;
        const left = new Map<Element, number>();
        let cut = '';
        if (!r || (!r.offsetParent && getComputedStyle(r).position !== 'fixed')) return { left, cut };
        for (const e of r.querySelectorAll<HTMLElement>(sel.items)) left.set(e, e.offsetLeft);
        const a = r.querySelector<HTMLElement>(sel.active);
        if (a && r.clientWidth)
            cut = `inset(${a.offsetTop}px ${r.clientWidth - a.offsetLeft - a.offsetWidth}px ${
                r.clientHeight - a.offsetTop - a.offsetHeight
            }px ${a.offsetLeft}px round ${a.offsetHeight / 2}px)`;
        return { left, cut };
    }
    function keep(now: ReturnType<typeof read>) {
        places.clear();
        for (const [e, x] of now.left) places.set(e, x);
        const i = ind.value;
        if (i) {
            i.style.clipPath = now.cut || clip;
            i.style.opacity = now.cut ? '1' : '0';
        }
        if (now.cut) clip = now.cut;
    }
    /** A resize or the font arriving: in place at once */
    const place = () => sel.on() && keep(read());
    async function glide() {
        await nextTick();
        if (!sel.on()) return;
        const was = clip;
        const before = new Map(places);
        const now = read();
        const i = ind.value;
        const hidden = !i || i.style.opacity !== '1';
        keep(now);
        if (reducedMotion() || !before.size) return;
        for (const [e, x] of now.left) {
            const d = (before.get(e) ?? x) - x;
            if (Math.abs(d) > 0.5)
                animate(e, [{ translate: `${d}px 0` }, { translate: '0 0' }], 'defaultSpatial', { fill: 'none' });
        }
        if (!i || !now.cut) return;
        if (hidden || !was)
            i.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, easing: 'linear', fill: 'none' });
        else if (was !== now.cut)
            animate(i, [{ clipPath: was }, { clipPath: now.cut }], 'defaultSpatial', { fill: 'none' });
    }
    onMounted(() => {
        ro = new ResizeObserver(place);
        if (row.value) ro.observe(row.value);
        void document.fonts?.ready.then(place);
    });
    onBeforeUnmount(() => ro?.disconnect());
    watch(row, (r, was) => {
        if (was) ro?.unobserve(was);
        if (r) ro?.observe(r);
    });
    watch(key, glide);
    return { place };
}
