<script setup lang="ts">
// A holder whose height follows its content on a spring instead of jumping: whatever changes
// inside (a first comment replacing "No comments yet", a row added or removed, a note swapped for
// a form), what sits below glides to its new place. Like TabPanels, for content that changes in
// place rather than by tab. The content's size is watched (ResizeObserver runs after layout and
// before paint, so the old height is pinned before the new one is ever drawn).
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { animate, reducedMotion } from '../lib/motion';

const holder = ref<HTMLElement>();
const inner = ref<HTMLElement>();
let last = -1;
let moving: Animation | undefined;
let ro: ResizeObserver | undefined;

onMounted(() => {
    ro = new ResizeObserver(() => {
        const h = holder.value;
        const box = inner.value;
        if (!h || !box) return;
        // Hidden (a closed dialog keeps its content mounted, display: none): forget the height, so
        // the first measure once it shows again is taken as is instead of gliding up from 0
        if (!h.getClientRects().length) {
            last = -1;
            moving?.cancel();
            return;
        }
        const to = box.offsetHeight;
        // The dialog around it is still running its open animation: its content arriving then is
        // part of the opening, not a change to glide
        const opening = h
            .closest('dialog')
            ?.getAnimations()
            .some((a) => a.playState === 'running');
        if (opening) {
            last = to;
            moving?.cancel();
            return;
        }
        // Where it was drawn last: the content's old height, or the glide's height when a change
        // comes in the middle of one
        const gliding = moving?.playState === 'running';
        const from = last < 0 ? to : gliding ? h.getBoundingClientRect().height : last;
        last = to;
        if (Math.abs(from - to) < 1 || reducedMotion()) return;
        moving?.cancel();
        h.style.overflow = 'clip';
        moving = animate(h, [{ height: `${from}px` }, { height: `${to}px` }], 'slowEffects', { fill: 'none' });
        moving.finished
            .catch(() => undefined)
            .finally(() => {
                if (h.getAnimations().length === 0) h.style.overflow = '';
            });
    });
    if (inner.value) ro.observe(inner.value);
});
onBeforeUnmount(() => ro?.disconnect());
</script>

<template>
    <div ref="holder" class="height-glide">
        <div ref="inner" class="height-glide-inner"><slot /></div>
    </div>
</template>

<style scoped>
/* The inner box is a block formatting context, so its children's margins stay inside its height */
.height-glide-inner {
    display: flow-root;
}
</style>
