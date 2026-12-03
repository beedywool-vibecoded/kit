<script setup lang="ts">
// M3 linear progress: a primary bar on a secondary-container track; the bar slides (transform,
// never width) when the value changes. `value` from 0 to `max` (1 by default; Forge counts to 100);
// null: still waiting to start (the bar sweeps, still under reduced motion).
// Look: --progress-height (4 px) and --progress-track (--secc); Forge's thicker bar on --sch sets them.
import { computed } from 'vue';

const props = withDefaults(defineProps<{ value: number | null; label: string; max?: number }>(), { max: 1 });
const frac = computed(() =>
    props.value === null || !(props.max > 0) ? null : Math.max(0, Math.min(1, props.value / props.max))
);
</script>

<template>
    <div
        class="pb"
        :class="{ wait: frac === null }"
        role="progressbar"
        :aria-label="label"
        aria-valuemin="0"
        aria-valuemax="100"
        :aria-valuenow="frac === null ? undefined : Math.round(frac * 100)"
    >
        <span class="ind" :style="frac === null ? undefined : { transform: `scaleX(${frac})` }" />
    </div>
</template>

<style scoped>
.pb {
    position: relative;
    height: var(--progress-height, 4px);
    border-radius: calc(var(--progress-height, 4px) / 2);
    background: var(--progress-track, var(--secc));
    overflow: hidden;
}
.ind {
    position: absolute;
    inset: 0;
    border-radius: inherit;
    background: var(--primary);
    transform-origin: left;
    transition: transform 0.3s var(--ease);
}
.wait .ind {
    width: 35%;
    transform: none;
    animation: sweep 1.4s var(--ease) infinite;
}
@keyframes sweep {
    from {
        translate: -100% 0;
    }
    to {
        translate: 300% 0;
    }
}
@media (prefers-reduced-motion: reduce) {
    .wait .ind {
        animation: none;
        width: 100%;
        opacity: 0.4;
    }
}
</style>
