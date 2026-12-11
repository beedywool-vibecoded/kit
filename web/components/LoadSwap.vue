<script setup lang="ts">
// A piece of a page whose data loads over the network: the skeleton (slot `skeleton`) while it
// loads, then the content (default slot), with the timing rules every app shares (lib/loadTiming.ts):
// - data already here (local, cached, a saved copy): the content at once, no skeleton, no fade;
// - nothing drawn for the first 300 ms, but the skeleton's place is kept (it is there, invisible),
//   so a quick load goes straight to the content and nothing below moves;
// - a skeleton once shown stays at least 500 ms, so it never flashes;
// - then it cross-fades to the content while the height glides from the skeleton's to the content's,
//   never clipping either (size the skeleton like the content and nothing moves at all);
// - once shown, the content stays: `ready` going back to false (a refetch) changes nothing. A new
//   subject (another song) is a new LoadSwap: give it a `:key`.
// Reduced motion: the same timing, no fade and no glide. Inside a HeightGlide, `:glide="false"`.
// A dialog that already waited for its data before opening (and then opens on the skeleton) passes
// `:delay="0"`: the wait is done, the skeleton shows at once and still stays its minimum.
//
//   <LoadSwap :ready="songs !== null">
//       <template #skeleton><SkeletonBlock kind="item" :count="3" /></template>
//       <SongList :songs="songs!" />
//   </LoadSwap>
import { onBeforeUnmount, ref, watch } from 'vue';
import { useLoadState } from '../lib/loadState';
import { animate, reducedMotion } from '../lib/motion';
import { kt } from '../lib/kitText';

const props = withDefaults(
    defineProps<{
        /** The data is here */
        ready: boolean;
        /** ms before the skeleton shows (300) */
        delay?: number;
        /** ms the skeleton stays once shown (500) */
        min?: number;
        /** false: no height glide of its own, for a LoadSwap inside a HeightGlide (which glides) */
        glide?: boolean;
    }>(),
    { delay: undefined, min: undefined, glide: true }
);

const { phase } = useLoadState(() => props.ready, { delay: props.delay, min: props.min });

// The swap: the skeleton fades out and the content fades in (both in the same grid cell) while the
// holder glides from the skeleton's height to the content's, all at once. Nothing is clipped: a
// content taller than its skeleton shows whole from the first frame instead of being cut flat
// until the glide catches up.
const holder = ref<HTMLElement>();
const content = ref<HTMLElement>();
let moving: Animation | undefined;
let from = -1;
watch(
    phase,
    (p, was) => {
        if (p !== 'content' || was === 'content' || !holder.value || !props.glide) return;
        from = holder.value.offsetHeight;
    },
    { flush: 'pre' }
);
watch(
    phase,
    (p) => {
        const h = holder.value;
        if (p !== 'content' || !h || from < 0) return;
        const start = from;
        from = -1;
        // The skeleton is still in the cell while it fades: the content's own height is the target
        const to = content.value?.offsetHeight ?? h.offsetHeight;
        if (Math.abs(start - to) < 1 || reducedMotion()) return;
        moving?.cancel();
        moving = animate(h, [{ height: `${start}px` }, { height: `${to}px` }], 'slowEffects', { fill: 'none' });
        moving.finished.catch(() => undefined);
    },
    { flush: 'post' }
);
onBeforeUnmount(() => moving?.cancel());
</script>

<template>
    <div ref="holder" class="load-swap">
        <Transition name="lsw">
            <div
                v-if="phase !== 'content'"
                class="lsw-skel"
                :class="{ shown: phase === 'skeleton' }"
                aria-busy="true"
                :aria-label="kt('loading')"
            >
                <slot name="skeleton" />
            </div>
        </Transition>
        <Transition name="lsw-in">
            <div v-if="phase === 'content'" ref="content" class="lsw-content">
                <slot />
            </div>
        </Transition>
    </div>
</template>

<style scoped>
.load-swap {
    display: grid;
    min-width: 0;
}
/* The skeleton and the content share one cell while they cross-fade */
.load-swap > * {
    grid-area: 1 / 1;
    min-width: 0;
}
/* Invisible while waiting (its place is kept); a SkeletonBlock inside drops its own delay */
.lsw-skel {
    --sk-delay: 0s;
    opacity: 0;
    transition: opacity 0.25s var(--ease);
    pointer-events: none;
}
.lsw-skel.shown {
    opacity: 1;
}
.lsw-leave-active {
    transition: opacity 0.2s var(--ease);
}
/* Two classes: beats .lsw-skel.shown */
.lsw-skel.lsw-leave-to {
    opacity: 0;
}
.lsw-in-enter-active {
    transition: opacity 0.28s var(--ease-decel);
}
.lsw-in-enter-from {
    opacity: 0;
}
@media (prefers-reduced-motion: reduce) {
    .lsw-skel,
    .lsw-leave-active,
    .lsw-in-enter-active {
        transition: none;
    }
}
</style>
