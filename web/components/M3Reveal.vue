<script setup lang="ts">
// Shows or hides its content by sliding its height (the same motion as M3Expand) and fading it:
// what is below slides along, nothing jumps. Reduced motion: instant (global rule in styles.css).
import { ref, watch } from 'vue';

const props = defineProps<{ show: boolean }>();
// Once open, the content may overflow (menus, pickers); it is clipped only during the motion
const settled = ref(props.show);
watch(
    () => props.show,
    () => (settled.value = false)
);
function onEnd(e: TransitionEvent) {
    if (e.target === e.currentTarget && e.propertyName === 'grid-template-rows') settled.value = props.show;
}
</script>

<template>
    <div class="reveal" :class="{ show, settled }" :inert="!show" :aria-hidden="!show" @transitionend="onEnd">
        <div class="inner"><slot /></div>
    </div>
</template>

<style scoped>
.reveal {
    display: grid;
    grid-template-rows: 0fr;
    opacity: 0;
    transition:
        grid-template-rows 0.32s var(--ease-decel),
        opacity 0.2s var(--ease);
}
.reveal.show {
    grid-template-rows: 1fr;
    opacity: 1;
}
.inner {
    overflow: hidden;
    min-height: 0;
    min-width: 0;
}
.reveal.show.settled > .inner {
    overflow: visible;
}
</style>
