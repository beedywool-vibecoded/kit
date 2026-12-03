// A floating bubble you can drag anywhere (an upload queue, a session's controls): it settles on the nearest side on a
// spring, clear of the phone's bar, the rail and the page's FAB (lib/bubbleMath.ts), and the spot is
// kept on this device. A tap (no drag) opens or closes its panel.
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch, type Ref, type WritableComputedRef } from 'vue';
import { animate, reducedMotion } from './motion';
import { topLayer } from './topLayer';
import { bubbleBounds, panelSide, placeOf, readPos, settle, type BubblePos, type Screen } from './bubbleMath';

export interface BubbleOptions {
    /** localStorage key of the spot */
    key: string;
    /** the panel's state */
    open: Ref<boolean> | WritableComputedRef<boolean>;
    size?: number;
    /** Where it sits before it was ever moved (default: right, as low as it may go) */
    initial?: BubblePos;
    /** The page's FAB, measured to stay above it (default `.fab`) */
    fab?: string;
    /** Something docked along the bottom over the page (Cadence's mini player: `.mini`): the bubble
     *  stays above it, and the FAB is read again when it moves */
    floor?: string;
    /** A tap, before the panel opens or closes */
    onTap?: () => void;
}

export function useBubble(bubble: Ref<HTMLElement | undefined>, o: BubbleOptions) {
    const SIZE = o.size ?? 56;
    const fabSel = o.fab ?? '.fab';
    const watchSel = o.floor ? `${fabSel}, ${o.floor}` : fabSel;
    let kept = null as string | null;
    try {
        kept = localStorage.getItem(o.key);
    } catch {
        // storage off: the default spot
    }
    const pos = reactive(readPos(kept, o.initial));
    // The screen as the page's fixed things see it (the FAB): a hidden fixed probe over the whole
    // page, without the scrollbar's gutter (html keeps it), with the safe area as its padding (JS
    // can't read env() directly). A dialog or full screen has no gutter: the whole window.
    const root = document.documentElement;
    const probe = document.createElement('div');
    probe.setAttribute('aria-hidden', 'true');
    probe.style.cssText =
        'position:fixed;inset:0;visibility:hidden;pointer-events:none;padding-bottom:env(safe-area-inset-bottom)';
    const page = reactive({
        w: window.innerWidth,
        h: window.innerHeight,
        inset: 0,
        fabTop: null as number | null,
        floor: null as number | null,
    });
    const win = reactive({ w: window.innerWidth, h: window.innerHeight });
    const measure = () => {
        page.w = probe.offsetWidth || window.innerWidth;
        page.h = probe.offsetHeight || window.innerHeight;
        page.inset = parseFloat(getComputedStyle(probe).paddingBottom) || 0;
        // The FAB and a docked bar may move with each other (Cadence): read where they are
        const fabEl = document.querySelector(fabSel);
        const floorEl = o.floor ? document.querySelector(o.floor) : null;
        page.fabTop = fabEl ? Math.round(fabEl.getBoundingClientRect().top) : null;
        page.floor = floorEl ? Math.round(floorEl.getBoundingClientRect().top) : null;
        win.w = window.innerWidth;
        win.h = window.innerHeight;
    };
    const sized = new ResizeObserver(measure);
    // M3Fab marks the page while it shows (`has-fab` on <html>)
    const fab = ref(root.classList.contains('has-fab'));
    const classes = new MutationObserver(() => (fab.value = root.classList.contains('has-fab')));
    // The FAB or the docked bar arriving or leaving: measured again once they've settled
    let settleTimer: ReturnType<typeof setTimeout> | undefined;
    const parts = new MutationObserver(() => {
        clearTimeout(settleTimer);
        settleTimer = setTimeout(measure, 450);
    });
    const onMoved = (e: Event) => {
        const t = e.target as Element | null;
        if (t?.matches?.(watchSel)) measure();
    };
    onMounted(() => {
        document.body.append(probe);
        measure();
        sized.observe(probe);
        window.addEventListener('resize', measure);
        classes.observe(root, { attributes: true, attributeFilter: ['class'] });
        parts.observe(document.body, { childList: true, subtree: true });
        // The FAB glides up when a bar docks: read it again once it has arrived
        document.addEventListener('transitionend', onMoved, true);
    });
    onBeforeUnmount(() => {
        window.removeEventListener('resize', measure);
        sized.disconnect();
        classes.disconnect();
        parts.disconnect();
        clearTimeout(settleTimer);
        document.removeEventListener('transitionend', onMoved, true);
        probe.remove();
    });
    const onPage = computed(() => topLayer.host === 'body' && !topLayer.fullscreen);
    const vw = computed(() => (onPage.value ? page.w : win.w));
    const vh = computed(() => (onPage.value ? page.h : win.h));

    const screen = computed<Screen>(() => ({
        vw: vw.value,
        vh: vh.value,
        size: SIZE,
        phone: vw.value <= 760,
        onPage: onPage.value,
        fab: fab.value,
        inset: page.inset,
        fabTop: page.fabTop,
        floor: page.floor,
    }));
    const bounds = computed(() => bubbleBounds(screen.value));
    const drag = ref<{ x: number; y: number } | null>(null);
    const place = computed(() => drag.value ?? placeOf(pos, bounds.value, screen.value));
    const style = computed(() => ({ left: `${place.value.x}px`, top: `${place.value.y}px` }));
    const side = computed(() => panelSide(place.value, screen.value));
    /** The room the panel has towards the middle (px), for a panel that scrolls inside */
    const room = computed(() => {
        const edge = bounds.value.top;
        return side.value.below
            ? vh.value - (screen.value.inset ?? 0) - edge - (place.value.y + SIZE + 8)
            : place.value.y - 8 - edge;
    });

    let start: { px: number; py: number; x: number; y: number; id: number } | null = null;
    let moved = false;
    function down(e: PointerEvent) {
        if (e.button > 0) return;
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        start = { px: e.clientX, py: e.clientY, x: place.value.x, y: place.value.y, id: e.pointerId };
        moved = false;
    }
    function move(e: PointerEvent) {
        if (!start || e.pointerId !== start.id) return;
        const dx = e.clientX - start.px;
        const dy = e.clientY - start.py;
        if (!moved && Math.hypot(dx, dy) < 6) return;
        moved = true;
        o.open.value = false;
        drag.value = { x: start.x + dx, y: start.y + dy };
    }
    function up(e: PointerEvent) {
        if (!start || e.pointerId !== start.id) return;
        start = null;
        if (!moved) {
            o.onTap?.();
            o.open.value = !o.open.value;
            return;
        }
        Object.assign(pos, settle(drag.value!, bounds.value, screen.value));
        drag.value = null;
        try {
            localStorage.setItem(o.key, JSON.stringify(pos));
        } catch {
            // kept for this visit only
        }
    }
    // It moves on a spring from where it was: let go (from under the finger to its side), or pushed by
    // the FAB, a dialog or full screen. Not while dragged, nor on a resize (it follows at once).
    watch([place, () => win.w, () => win.h], ([to, w, h], [from, w0, h0]) => {
        if (drag.value || w !== w0 || h !== h0 || !bubble.value || reducedMotion()) return;
        if (from.x === to.x && from.y === to.y) return;
        animate(
            bubble.value,
            [{ transform: `translate(${from.x - to.x}px, ${from.y - to.y}px)` }, { transform: 'none' }],
            'defaultSpatial',
            { fill: 'none' }
        );
    });
    const cancel = () => ((start = null), (drag.value = null));

    return {
        drag,
        place,
        style,
        side,
        room,
        handlers: { pointerdown: down, pointermove: move, pointerup: up, pointercancel: cancel },
    };
}
