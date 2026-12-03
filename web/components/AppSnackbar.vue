<script setup lang="ts">
// The one snackbar (toast() / toastError() in lib/ui). It must show, and answer taps, above modal
// dialogs and full screen too: it lives in the top layer, in the topmost open dialog
// (lib/topLayer.ts), above everything else there (Stash).
// Where it sits: --snackbar-bottom (24 px) and, on a phone, --snackbar-bottom-phone (96 px: above
// the bottom bar). An app whose bar or floating button sits elsewhere sets them on :root. While an
// M3Fab shows (`has-fab` on <html>) it rises above the button.
import { ref, watch } from 'vue';
import { snackbar } from '../lib/ui';
import { kt } from '../lib/kitText';
import { raiseLayers, registerLayer, topLayer } from '../lib/topLayer';

const visible = ref(false);
const el = ref<HTMLElement>();
let timer: ReturnType<typeof setTimeout> | undefined;
registerLayer(el, 40);

watch(
    () => snackbar.id,
    async () => {
        // Above whatever opened since it last showed
        await raiseLayers();
        visible.value = true;
        clearTimeout(timer);
        // An error or an action ("Undo") needs time to be read and reached
        if (!snackbar.sticky)
            timer = setTimeout(() => (visible.value = false), snackbar.error || snackbar.action ? 7000 : 4000);
    }
);
</script>

<template>
    <Teleport :to="topLayer.host">
        <div
            ref="el"
            popover="manual"
            class="snackbar"
            :class="{ visible, error: snackbar.error }"
            role="status"
            aria-live="polite"
        >
            <span class="grow">{{ snackbar.text }}</span>
            <button
                v-if="snackbar.action"
                class="btn btn-text st action"
                type="button"
                @click="(snackbar.onAction?.(), (visible = false))"
            >
                {{ snackbar.action }}
            </button>
            <button class="btn btn-text st" type="button" @click="visible = false">{{ kt('dismiss') }}</button>
        </div>
    </Teleport>
</template>

<style scoped>
.snackbar {
    position: fixed;
    /* The popover's own placement (centred, bordered, scrolling box) gives way to the snackbar's */
    inset: auto auto var(--snackbar-bottom, 24px) 50%;
    margin: 0;
    border: none;
    overflow: visible;
    height: auto;
    z-index: 50;
    display: flex;
    align-items: center;
    gap: 12px;
    width: min(560px, calc(100vw - 32px));
    min-height: 48px;
    padding: 6px 8px 6px 18px;
    border-radius: 12px;
    background: var(--on-surface);
    color: var(--surface);
    font-size: 14px;
    box-shadow: 0 6px 20px rgba(0, 0, 0, 0.35);
    translate: -50% 140%;
    opacity: 0;
    transition:
        translate 0.35s var(--ease-decel),
        opacity 0.2s;
    pointer-events: none;
}
.snackbar.visible {
    translate: -50% 0;
    opacity: 1;
    pointer-events: auto;
}
.snackbar.error {
    background: var(--ec);
    color: var(--on-ec);
}
.snackbar .btn-text {
    color: inherit;
}
.snackbar .action {
    color: var(--pc);
}
/* In an error, the action reads in the snackbar's own colour */
.snackbar.error .action {
    color: inherit;
}
@media (max-width: 760px) {
    .snackbar {
        bottom: var(--snackbar-bottom-phone, 96px);
    }
}
/* Above the page's floating action button (M3Fab, 56 px + 16 px) */
:global(:root.has-fab) .snackbar {
    bottom: var(--snackbar-bottom-fab, 96px);
}
@media (max-width: 760px) {
    :global(:root.has-fab) .snackbar {
        bottom: var(--snackbar-bottom-fab-phone, 168px);
    }
}
</style>
