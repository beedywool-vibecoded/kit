<script setup lang="ts">
// The content under tabs. Switching tabs never jumps: the old panel fades out, the new one fades
// in, and the holder's height moves between the two on a spring (no overshoot), so a long tab
// followed by a short one shrinks smoothly and the page scroll follows instead of snapping.
// Usage: <TabPanels :panel="tab"><template v-if="tab === 'a'">…</template>…</TabPanels>
// The panel is re-created whenever `panel` changes. Needs glideScrollTo in lib/motion (Cadence's).
import { onBeforeUnmount, ref } from 'vue';
import { animate, glideScrollTo, reducedMotion } from '../lib/motion';

defineProps<{ panel: string | number }>();
const holder = ref<HTMLElement>();
let from = 0;
let resize: Animation | undefined;

function onBeforeLeave() {
    const h = holder.value;
    if (!h) return;
    resize?.cancel();
    from = h.offsetHeight;
    // Pinned while the old panel leaves, so nothing below moves up for a moment
    h.style.height = `${from}px`;
    // Scrolled down into the old panel: the page glides back up to the tabs while it fades, and the
    // new panel comes in from its top. Left where it was, a long panel giving way to a short one
    // pulled the page up thousands of pixels in a blink as the height shrank under it.
    const top = h.getBoundingClientRect().top + window.scrollY;
    // Near the top of the page (a tab bar under a title): all the way up; further down: the tabs
    // just above the panel stay in sight
    const target = top < window.innerHeight * 0.6 ? 0 : top - 96;
    if (window.scrollY > target + 1) glideScrollTo(target);
}

function onLeave(el: Element, done: () => void) {
    animate(el, [{ opacity: 1 }, { opacity: 0 }], 'fastEffects').finished.then(done, done);
}

// The new panel often grows while the height moves (its data, its pictures arriving): the move
// was aimed at its first height, and clipping to it cut the cards that came in meanwhile. A panel
// that changes size mid-move gets a new move from where the height is to its new height.
let watching: ResizeObserver | null = null;
function glide(h: HTMLElement, fromPx: number, toPx: number) {
    resize?.cancel();
    h.style.overflow = 'clip';
    const a = animate(h, [{ height: `${fromPx}px` }, { height: `${toPx}px` }], 'slowEffects', { fill: 'none' });
    resize = a;
    a.finished
        .catch(() => undefined)
        .finally(() => {
            if (resize !== a) return;
            h.style.overflow = '';
            watching?.disconnect();
            watching = null;
        });
}

function onEnter(el: Element, done: () => void) {
    const h = holder.value;
    if (!h) return done();
    h.style.height = '';
    const to = h.offsetHeight;
    animate(el, [{ opacity: 0 }, { opacity: 1 }], 'defaultEffects').finished.then(done, done);
    if (!from || from === to || reducedMotion()) return;
    glide(h, from, to);
    watching?.disconnect();
    let target = to;
    watching = new ResizeObserver(() => {
        const next = (el as HTMLElement).offsetHeight;
        if (next === target || !resize) return;
        target = next;
        glide(h, h.getBoundingClientRect().height, next);
    });
    watching.observe(el);
}
onBeforeUnmount(() => watching?.disconnect());
</script>

<template>
    <div ref="holder" class="tab-panels">
        <Transition mode="out-in" :css="false" @before-leave="onBeforeLeave" @leave="onLeave" @enter="onEnter">
            <div :key="panel" class="tab-panel"><slot /></div>
        </Transition>
    </div>
</template>
