<script setup lang="ts">
// The page's main action as an M3 floating action button, bottom right: icon-only (56 px) on a
// phone, above the bottom bar; extended with its label on a computer. Teleported to the body, so a
// page fading in (moved with `translate`) never carries it along. While shown, the page gets room
// under its content (`has-fab` on <html>: the last row of photos is never under it) and the snackbar
// rises above it. It arrives and leaves with a fade and a small scale, never pops.
// Where it sits: --fab-bottom (24 px) and, on a phone, --fab-bottom-phone (16 px above a 64 px bar);
// an app with something docked at the bottom (Cadence's mini-player) raises them on :root.
import { onBeforeUnmount, ref, watch } from 'vue';
import Icon, { type IconName } from './Icon.vue';

const props = withDefaults(defineProps<{ icon: IconName; label: string; show?: boolean; disabled?: boolean }>(), {
    show: true,
    disabled: false,
});
defineEmits<{ click: [] }>();

// The label shows on a computer: the tooltip names the icon alone, on a phone (design.md: 760 px)
const query = window.matchMedia('(min-width: 761px)');
const wide = ref(query.matches);
const onQuery = (e: MediaQueryListEvent) => (wide.value = e.matches);
query.addEventListener('change', onQuery);

// Counted: one FAB leaving while the next page's arrives keeps the room
let holding = false;
function hold(on: boolean) {
    if (on === holding) return;
    holding = on;
    const root = document.documentElement;
    const n = Number(root.dataset.fabs ?? 0) + (on ? 1 : -1);
    root.dataset.fabs = String(Math.max(0, n));
    root.classList.toggle('has-fab', n > 0);
}
watch(
    () => props.show,
    (s) => hold(s),
    { immediate: true }
);
onBeforeUnmount(() => {
    hold(false);
    query.removeEventListener('change', onQuery);
});
</script>

<template>
    <Teleport to="body">
        <Transition name="fab">
            <button
                v-if="show"
                v-tip="wide ? undefined : label"
                type="button"
                class="fab st"
                :aria-label="label"
                :disabled="disabled"
                @click="$emit('click')"
            >
                <Icon :name="icon" :size="24" /><span class="fab-lbl">{{ label }}</span>
            </button>
        </Transition>
    </Teleport>
</template>

<style scoped>
.fab {
    position: fixed;
    right: 24px;
    bottom: var(--fab-bottom, 24px);
    /* under the phone's bar (10) and the hub's scrim (28): a menu opening covers it */
    z-index: 9;
    display: inline-flex;
    align-items: center;
    gap: 12px;
    height: 56px;
    padding: 0 20px 0 16px;
    border: none;
    border-radius: 16px;
    background: var(--pc);
    color: var(--on-pc);
    font: inherit;
    font-size: 14px;
    font-weight: 600;
    box-shadow:
        0 1px 3px rgb(0 0 0 / 0.3),
        0 4px 8px 3px rgb(0 0 0 / 0.15);
    cursor: pointer;
    transition:
        box-shadow 0.2s var(--ease),
        opacity 0.2s var(--ease);
}
@media (hover: hover) {
    .fab:hover:not(:disabled) {
        box-shadow:
            0 2px 3px rgb(0 0 0 / 0.3),
            0 6px 10px 4px rgb(0 0 0 / 0.15);
    }
}
.fab:disabled {
    opacity: 0.38;
    cursor: default;
}
/* Phone: a 56 px icon button, 16 px above the bottom bar */
@media (max-width: 760px) {
    .fab {
        right: 16px;
        bottom: var(--fab-bottom-phone, calc(64px + 16px + env(safe-area-inset-bottom)));
        justify-content: center;
        width: 56px;
        padding: 0;
    }
    .fab-lbl {
        display: none;
    }
}
.fab-enter-active {
    transition:
        opacity 0.2s var(--ease-decel),
        scale 0.36s cubic-bezier(0.34, 1.56, 0.64, 1);
}
.fab-leave-active {
    transition:
        opacity 0.18s var(--ease),
        scale 0.18s var(--ease);
}
.fab-enter-from,
.fab-leave-to {
    opacity: 0;
    scale: 0.6;
}
</style>
