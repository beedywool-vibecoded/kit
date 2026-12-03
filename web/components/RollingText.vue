<script setup lang="ts">
// A clock that rolls: each character sits in its own slot, and a changed one slides out while the
// new one slides in (from above when counting down, from below when time goes up), like an
// odometer. Reduced motion: it just changes (global rule in styles.css).
// A roll caught mid-way (a throttled background tab, ticks faster than the roll) used to leave two
// digits stacked (Lock and Stash dropped the roll for it): a change that comes while the tab is
// hidden or less than 400 ms after the last one just swaps, with nothing left behind.
// `still`: never roll (plain tabular figures that change in place).
import { computed, ref, watch } from 'vue';

const props = defineProps<{ text: string; up?: boolean; still?: boolean }>();
const chars = computed(() => props.text.split(''));
const swap = ref(false);
let last = 0;
watch(
    () => props.text,
    () => {
        const now = performance.now();
        swap.value = document.hidden || now - last < 400;
        last = now;
    },
    { flush: 'pre' }
);
</script>

<template>
    <span v-if="still" class="roll still">{{ text }}</span>
    <span v-else class="roll" :class="{ up, swap }" :aria-label="text">
        <!-- A new length (a minute digit appears) rebuilds the slots without rolling -->
        <span v-for="(c, i) in chars" :key="`${chars.length}:${i}`" class="slot" aria-hidden="true">
            <Transition name="roll">
                <span :key="c" class="ch">{{ c }}</span>
            </Transition>
        </span>
    </span>
</template>

<style scoped>
.roll {
    font-variant-numeric: tabular-nums;
}
.roll:not(.still) {
    display: inline-flex;
    --from: -70%;
    --to: 70%;
}
.roll.up {
    --from: 70%;
    --to: -70%;
}
.slot {
    position: relative;
    display: inline-block;
    overflow: hidden;
    /* Room for the motion without clipping the glyphs */
    padding: 0.08em 0;
    margin: -0.08em 0;
}
.ch {
    display: inline-block;
}
.roll-enter-active,
.roll-leave-active {
    transition:
        translate 0.38s cubic-bezier(0.2, 0.9, 0.3, 1.15),
        opacity 0.3s var(--ease);
}
.roll-leave-active {
    position: absolute;
    inset: 0.08em 0 auto 0;
}
.roll-enter-from {
    translate: 0 var(--from);
    opacity: 0;
}
.roll-leave-to {
    translate: 0 var(--to);
    opacity: 0;
}
.swap .roll-enter-active {
    transition: none;
}
.swap .roll-leave-active {
    display: none;
}
</style>
