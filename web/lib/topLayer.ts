// What must show (and answer taps) above everything, modal dialogs and full screen included: an
// upload bubble, the snackbar, a session's shield and controls. A modal dialog makes everything outside
// it inert, so such a layer moves into the topmost open one (Teleport to `topLayer.host`) and lives in
// the top layer as a manual popover, drawn above the dialog whatever its own layout. Going full screen
// hides every popover (the Fullscreen API says so) and a dialog opening puts itself on top: each
// change shows them again, in their order (`registerLayer`). A dialog marked `data-no-float` (an
// editor whose controls a bubble would cover) sets `bare`, and the layers stay out of it.
import { nextTick, onBeforeUnmount, onMounted, reactive, type Ref } from 'vue';

export const topLayer = reactive({
    /** Where the layers live: the topmost open modal dialog, else the page */
    host: 'body' as HTMLElement | 'body',
    /** Something is in full screen (a viewer, a slideshow, a video's own) */
    fullscreen: false,
    /** An open dialog wants nothing floating over it */
    bare: false,
});

const layers = new Map<HTMLElement, number>();
// Modal dialogs in the order they opened: the last one is on top
let opened: HTMLDialogElement[] = [];
let started = false;
let raising = false;
// What the layers were last placed over: a DOM change that leaves it as is needs nothing (showing a
// popover again would take the focus out of it)
let placedOver: unknown[] = [];

/** Shows every layer again, lowest first: the last shown is drawn on top. */
export async function raiseLayers() {
    if (raising) return;
    raising = true;
    await nextTick();
    raising = false;
    for (const [el] of [...layers].sort((a, b) => a[1] - b[1])) {
        if (!el.isConnected || typeof el.showPopover !== 'function' || !el.hasAttribute('popover')) continue;
        try {
            if (el.matches(':popover-open')) el.hidePopover();
            el.showPopover();
        } catch {
            // inside a dialog that is closing: placed again on the next change
        }
    }
}

/** Follows the dialogs and full screen: the layers go into the topmost dialog, or back to the page. */
async function place() {
    opened = opened.filter((d) => d.isConnected && d.open && d.matches(':modal'));
    for (const d of document.querySelectorAll('dialog'))
        if (d.open && d.matches(':modal') && !opened.includes(d)) opened.push(d);
    topLayer.bare = opened.some((d) => d.hasAttribute('data-no-float'));
    // A layer never moves into a dialog that lives inside a layer (it would hold itself)
    const free = opened.filter((d) => ![...layers.keys()].some((l) => l.contains(d)));
    const top = free[free.length - 1] ?? 'body';
    topLayer.fullscreen = Boolean(document.fullscreenElement);
    const over = [...opened, document.fullscreenElement, layers.size];
    if (over.length === placedOver.length && over.every((x, i) => x === placedOver[i])) return;
    placedOver = over;
    if (topLayer.host !== top) {
        topLayer.host = top;
        // Moved: a popover taken out of the page is closed, shown again once Vue has moved it
        await nextTick();
    }
    await raiseLayers();
}

function start() {
    if (started) return;
    started = true;
    const watcher = new MutationObserver((changes) => {
        if (changes.some((c) => c.target instanceof HTMLDialogElement || c.type === 'childList')) void place();
    });
    watcher.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['open'] });
    document.addEventListener('fullscreenchange', () => void place());
    void place();
}

/**
 * A layer: `el` is a `popover="manual"` element teleported to `topLayer.host`. `order` puts it
 * above lower ones.
 */
export function registerLayer(el: Ref<HTMLElement | undefined>, order: number) {
    let mine: HTMLElement | undefined;
    onMounted(() => {
        start();
        mine = el.value;
        if (mine) layers.set(mine, order);
        void raiseLayers();
    });
    onBeforeUnmount(() => {
        if (mine) layers.delete(mine);
    });
}
