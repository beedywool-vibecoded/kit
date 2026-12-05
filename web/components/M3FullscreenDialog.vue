<script setup lang="ts">
// A long form. On a phone: the M3 full-screen dialog (native <dialog>: focus trap and top layer for
// free), with Close on the left of a top bar, the title, the confirming action on the right; the
// content scrolls inside, the page behind does not. On a computer: the normal popup (M3Dialog,
// 720 px), title and close button at the top, Cancel and the same action at the bottom. Escape (or
// the back gesture), Close and Cancel go through `beforeClose`, which may keep it open.
// `wide`: the large popup on a computer (a 3D view beside its checks) instead of the 720 px one.
// An `actions` slot replaces Cancel + action: the buttons sit at the bottom on both (on a phone, in
// a bar of their own under the content).
// A `header` slot holds small icon buttons beside the title (Delete, Edit…), as M3Dialog's does: in
// the popup's header on a computer, in the top bar before the action on a phone.
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import M3Dialog from './M3Dialog.vue';
import { lockScroll, unlockScroll } from '../lib/scrollLock';
import { kt } from '../lib/kitText';
import Icon from './Icon.vue';

const open = defineModel<boolean>({ required: true });
// noCancel: edits are saved as they're made (a guided editor, for example), so the computer popup has no Cancel
const props = defineProps<{
    title: string;
    beforeClose?: () => boolean | Promise<boolean>;
    noCancel?: boolean;
    wide?: boolean;
}>();
const el = ref<HTMLDialogElement>();
const popup = ref<InstanceType<typeof M3Dialog>>();

// Phone or computer, the same breakpoint as the rest of the layout (design.md: 760 px)
const query = typeof window !== 'undefined' ? window.matchMedia('(min-width: 761px)') : null;
const computer = ref(query?.matches ?? false);
const onQuery = (e: MediaQueryListEvent) => (computer.value = e.matches);
query?.addEventListener('change', onQuery);
onBeforeUnmount(() => query?.removeEventListener('change', onQuery));

let locked = false;
function sync() {
    if (computer.value || !el.value) return;
    if (open.value && !el.value.open) el.value.showModal();
    if (!open.value && el.value.open) el.value.close();
    if (open.value && !locked) {
        lockScroll();
        locked = true;
    } else if (!open.value && locked) {
        unlockScroll();
        locked = false;
    }
}
watch([open, computer], sync);
onMounted(sync);
onBeforeUnmount(() => locked && unlockScroll());

async function tryClose() {
    if (computer.value) return popup.value?.tryClose();
    if (props.beforeClose && !(await props.beforeClose())) return;
    open.value = false;
}
// Escape: the browser would close it at once; the discard check decides
function onCancel(e: Event) {
    e.preventDefault();
    void tryClose();
}
defineExpose({ tryClose });
</script>

<template>
    <M3Dialog
        v-if="computer"
        ref="popup"
        v-model="open"
        :title="title"
        :medium="!wide"
        :wide="wide"
        :before-close="beforeClose"
    >
        <template v-if="$slots.header" #header><slot name="header" /></template>
        <slot />
        <template #actions>
            <slot v-if="$slots.actions" name="actions" />
            <template v-else>
                <button v-if="!noCancel" type="button" class="btn btn-text st" @click="tryClose">
                    {{ kt('cancel') }}
                </button>
                <slot name="action" />
            </template>
        </template>
    </M3Dialog>
    <dialog v-else ref="el" class="fs" :aria-label="title" @cancel="onCancel" @close="open = false">
        <header class="bar">
            <button
                v-tip="kt('close')"
                type="button"
                class="icon-btn st close"
                :aria-label="kt('close')"
                @click="tryClose"
            >
                <Icon name="close" />
            </button>
            <h2 class="ellipsis">{{ title }}</h2>
            <slot name="header" />
            <slot name="action" />
        </header>
        <div class="content"><slot /></div>
        <footer v-if="$slots.actions" class="foot"><slot name="actions" /></footer>
    </dialog>
</template>

<style scoped>
dialog.fs {
    --dlg-bg: var(--surface, var(--bg));
    box-sizing: border-box;
    width: min(720px, 100vw);
    max-width: none;
    height: 100dvh;
    max-height: none;
    margin: 0 auto;
    padding: 0;
    border: none;
    border-radius: 0;
    background: var(--dlg-bg);
    color: var(--on-surface);
    overflow: hidden;
    display: none;
    flex-direction: column;
    transition:
        translate 0.24s var(--ease),
        opacity 0.24s var(--ease),
        overlay 0.24s allow-discrete,
        display 0.24s allow-discrete;
}
dialog.fs[open] {
    display: flex;
    animation: fs-up 0.4s var(--ease-decel);
}
dialog.fs:not([open]) {
    translate: 0 48px;
    opacity: 0;
}
@keyframes fs-up {
    from {
        translate: 0 64px;
        opacity: 0;
    }
}
dialog.fs::backdrop {
    background: rgba(0, 0, 0, 0.5);
    transition:
        opacity 0.24s var(--ease),
        overlay 0.24s allow-discrete,
        display 0.24s allow-discrete;
}
dialog.fs:not([open])::backdrop {
    opacity: 0;
}
@media (prefers-reduced-motion: reduce) {
    dialog.fs,
    dialog.fs[open],
    dialog.fs::backdrop {
        transition: none;
        animation: none;
    }
}
.bar {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: calc(64px + env(safe-area-inset-top));
    /* Clear of the status bar in a native shell (0 in a browser) */
    padding: calc(8px + env(safe-area-inset-top)) 12px 8px 8px;
    flex: none;
    border-bottom: 1px solid var(--sch);
}
/* The close button is a 44 px target, like every dialog's (design.md §4) */
.bar > .close {
    width: 44px;
    height: 44px;
    border-radius: 22px;
}
.bar h2 {
    flex: 1;
    min-width: 0;
    font-size: 22px;
}
.content {
    flex: 1;
    min-height: 0;
    overflow-x: hidden;
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: 16px 16px calc(24px + env(safe-area-inset-bottom));
}
/* A popup's own scrolling block (.dialog-scroll): here the whole content scrolls already */
dialog.fs .content :slotted(.dialog-scroll) {
    max-height: none;
    overflow: visible;
    margin-right: 0;
    padding-right: 0;
}
dialog.fs .content:has(+ .foot) {
    padding-bottom: 16px;
}
.foot {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 8px;
    flex: none;
    flex-wrap: wrap;
    padding: 12px 16px calc(12px + env(safe-area-inset-bottom));
    border-top: 1px solid var(--sch);
}
</style>
