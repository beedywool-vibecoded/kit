<script setup lang="ts">
// Native <dialog>: focus trap, Escape and the top layer for free.
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { lockScroll, unlockScroll } from '../lib/scrollLock';
import { kt } from '../lib/kitText';
import Icon from './Icon.vue';

const open = defineModel<boolean>({ required: true });
// sheet: a long task (detail, long form); on a phone it becomes a large floating card that
// scrolls as one block (wide dialogs too). Never full screen, never glued to the bottom.
// noClose: an M3 confirmation, closed by its own buttons (no close button)
// medium: 720 px wide on a computer (a long form: M3FullscreenDialog uses it there)
// beforeClose: Close, Escape and a click outside go through it; false keeps it open (discard check)
const props = defineProps<{
    title: string;
    wide?: boolean;
    sheet?: boolean;
    medium?: boolean;
    noClose?: boolean;
    beforeClose?: () => boolean | Promise<boolean>;
    // closeLabel: the close button's name for one dialog; the app-wide word is kitText's `close`
    closeLabel?: string;
}>();
const el = ref<HTMLDialogElement>();

let locked = false;
function sync() {
    if (!el.value) return;
    if (open.value && !el.value.open) el.value.showModal();
    if (!open.value && el.value.open) el.value.close();
    // The page behind a modal must not scroll.
    if (open.value && !locked) {
        lockScroll();
        locked = true;
    } else if (!open.value && locked) {
        unlockScroll();
        locked = false;
    }
}
watch(open, sync);
onMounted(sync);
onBeforeUnmount(() => locked && unlockScroll());

async function tryClose() {
    if (props.beforeClose && !(await props.beforeClose())) return;
    open.value = false;
}
// Escape: the browser would close it at once; the discard check decides
function onCancel(e: Event) {
    if (!props.beforeClose) return;
    e.preventDefault();
    void tryClose();
}
defineExpose({ tryClose });
</script>

<template>
    <dialog
        ref="el"
        :class="{ wide, medium, sheet: sheet || wide || medium }"
        :aria-label="title"
        @cancel="onCancel"
        @close="open = false"
        @click.self="tryClose"
    >
        <div class="body">
            <header>
                <h2>{{ title }}</h2>
                <slot name="header" />
                <button
                    v-if="!noClose"
                    class="close-btn st"
                    type="button"
                    :aria-label="closeLabel ?? kt('close')"
                    @click="tryClose"
                >
                    <Icon name="close" />
                </button>
            </header>
            <slot />
            <footer v-if="$slots.actions"><slot name="actions" /></footer>
        </div>
    </dialog>
</template>

<style scoped>
/* The content scrolls inside, 20 px from the top and bottom: the scrollbar stays on the straight
   part of the edge and never bites the rounded corners.
   Extension points (CSS variables, set by the app on :root or on one dialog):
   --dlg-surface   the dialog's own surface (default --sch)
   --dlg-raise-1   what fields and rows inside take (default --schh, one step up)
   --dlg-raise-2   fields and switches inside a FormSection of a dialog (default: the dialog's own
                   surface, one step back down, so they stand apart from the section) */
dialog {
    width: min(480px, calc(100vw - 32px));
    max-height: calc(100vh - 48px);
    padding: 20px 0;
    overflow: hidden;
    border: none;
    border-radius: 28px;
    --dlg-bg: var(--dlg-surface, var(--sch));
    background: var(--dlg-bg);
    color: var(--on-surface);
}
dialog.wide {
    width: min(1100px, calc(100vw - 32px));
}
dialog.medium {
    width: min(720px, calc(100vw - 32px));
}
/* Phone: large dialogs stay a floating card, never glued to the screen's edges. 12 px from the
   sides, 16 px from the top and bottom (plus the safe areas); the card scrolls as one block, its
   header and actions stick to its own rounded top and bottom. */
@media (max-width: 760px) {
    dialog.sheet {
        width: calc(100vw - 24px);
        max-width: none;
        max-height: calc(100dvh - 32px - env(safe-area-inset-top) - env(safe-area-inset-bottom));
        margin: auto;
        border-radius: 28px;
        padding: 0;
        overflow-y: auto;
        overscroll-behavior: contain;
    }
    /* Sticky header: the close button stays in reach while scrolling */
    /* `>`: a dialog opened from inside a sheet (nested in its DOM) keeps a normal dialog's spacing */
    dialog.sheet > .body > header {
        position: sticky;
        top: 0;
        z-index: 2;
        margin: -20px -20px 0;
        padding: 20px 20px 8px;
        background: var(--dlg-bg);
    }
    dialog.sheet > .body {
        box-sizing: border-box;
        overflow: visible;
        max-height: none;
        padding: 20px;
    }
    dialog.sheet[open] {
        animation: sheet-up 0.32s var(--ease-decel);
    }
    /* Actions always visible at the bottom of the card */
    dialog.sheet > .body > footer {
        position: sticky;
        bottom: 0;
        z-index: 2;
        margin: 0 -20px -20px;
        padding: 12px 20px 20px;
        background: var(--dlg-bg);
        box-shadow: 0 -1px 0 var(--outline-v);
    }
}
@keyframes sheet-up {
    from {
        translate: 0 40px;
        opacity: 0;
    }
}
/* Half-open foldable: the dialog opens in the right half, never on the hinge */
@media (horizontal-viewport-segments: 2) {
    dialog,
    dialog.wide {
        width: calc(env(viewport-segment-width 1 0) - 32px);
        max-width: none;
        margin-left: calc(env(viewport-segment-left 1 0) + 16px);
        margin-right: 16px;
    }
}
dialog::backdrop {
    background: rgba(0, 0, 0, 0.5);
}
.body {
    overscroll-behavior: contain;
}
dialog[open] {
    animation: pop 0.3s var(--ease-decel);
}
/* Animated close: the dialog and its scrim fade before leaving the top layer */
dialog {
    transition:
        opacity 0.18s var(--ease),
        scale 0.18s var(--ease),
        translate 0.2s var(--ease),
        overlay 0.2s allow-discrete,
        display 0.2s allow-discrete;
}
dialog:not([open]) {
    opacity: 0;
    scale: 0.96;
}
dialog.sheet:not([open]) {
    scale: 1;
}
dialog::backdrop {
    transition:
        opacity 0.2s var(--ease),
        overlay 0.2s allow-discrete,
        display 0.2s allow-discrete;
}
dialog:not([open])::backdrop {
    opacity: 0;
}
@media (max-width: 760px) {
    dialog.sheet:not([open]) {
        translate: 0 40px;
    }
}
@media (prefers-reduced-motion: reduce) {
    dialog,
    dialog::backdrop,
    dialog[open] {
        transition: none;
        animation: none;
    }
}
@keyframes pop {
    from {
        opacity: 0;
        scale: 0.94;
    }
}
.body {
    /* On the dialog's surface (sch), fields and inner surfaces go one step up, else they melt into
       it (the M3 filled field is surface-container-highest) */
    --sch: var(--dlg-raise-1, var(--schh));
    /* A FormSection here is already one step up: its fields step back to the dialog's surface */
    --sect-row: var(--dlg-raise-2, var(--dlg-bg));
    /* A dialog opened from inside this one keeps the real dialog surface, not the raised one */
    --dlg-surface: var(--dlg-bg);
    display: flex;
    flex-direction: column;
    gap: 16px;
    padding: 0 24px 8px;
    max-height: calc(100vh - 88px);
    overflow-x: hidden;
    overflow-y: auto;
}
header {
    display: flex;
    align-items: center;
    gap: 12px;
}
header h2 {
    flex: 1;
    min-width: 0;
    font-size: 22px;
    /* Long names without spaces (file names) wrap instead of pushing the close button out */
    overflow-wrap: anywhere;
}
footer {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
}
</style>
