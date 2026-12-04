<script setup lang="ts">
// The editor's Save, an M3 Expressive split button: the main action (Save, or Save copy for who may
// only copy) and, joined to it, the arrow that opens the other ways (Save as copy, Revert to original
// with how long the original is kept, Start over). The menu opens under it, inside the editor (so it
// takes the editor's dark roles and stays above its picture); Escape or a tap elsewhere closes it.
import { nextTick, onBeforeUnmount, ref } from 'vue';
import Icon, { type IconName } from './Icon.vue';
import { kt } from '../lib/kitText';

export interface SaveItem {
    label: string;
    icon: IconName;
    /** one short line under the label */
    hint?: string;
    disabled?: boolean;
    run: () => void;
}
defineProps<{ label: string; disabled?: boolean; items: SaveItem[] }>();
const emit = defineEmits<{ save: [] }>();

const open = ref(false);
const root = ref<HTMLElement>();
function outside(e: Event) {
    if (!root.value?.contains(e.target as Node)) hide();
}
async function show() {
    open.value = true;
    document.addEventListener('pointerdown', outside, true);
    await nextTick();
    root.value?.querySelector<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')?.focus();
}
function hide() {
    open.value = false;
    document.removeEventListener('pointerdown', outside, true);
}
function onKey(e: KeyboardEvent) {
    if (e.key !== 'Escape' || !open.value) return;
    // The menu closes, not the editor
    e.preventDefault();
    e.stopPropagation();
    hide();
    root.value?.querySelector<HTMLButtonElement>('.more')?.focus();
}
function pick(i: SaveItem) {
    hide();
    i.run();
}
onBeforeUnmount(hide);
</script>

<template>
    <div ref="root" class="split" @keydown="onKey">
        <button type="button" class="main st" :disabled="disabled" @click="emit('save')">{{ label }}</button>
        <button
            v-tip="kt('edMoreWaysToSave')"
            type="button"
            class="more st"
            :class="{ open }"
            :aria-label="kt('edMoreWaysToSave')"
            aria-haspopup="menu"
            :aria-expanded="open"
            :disabled="disabled && items.every((i) => i.disabled)"
            @click="open ? hide() : show()"
        >
            <Icon name="arrowDrop" />
        </button>
        <Transition name="menu">
            <div v-if="open" class="menu" role="menu">
                <button
                    v-for="i in items"
                    :key="i.label"
                    type="button"
                    role="menuitem"
                    class="item st"
                    :disabled="i.disabled"
                    @click="pick(i)"
                >
                    <Icon :name="i.icon" :size="20" />
                    <span class="txt"
                        ><span>{{ i.label }}</span
                        ><span v-if="i.hint" class="hint">{{ i.hint }}</span></span
                    >
                </button>
            </div>
        </Transition>
    </div>
</template>

<style scoped>
.split {
    position: relative;
    flex: none;
    display: flex;
    gap: 2px;
}
.main,
.more {
    height: 40px;
    border: none;
    background: var(--primary);
    color: var(--on-primary);
    font: inherit;
    font-size: 14px;
    font-weight: 600;
    cursor: pointer;
    transition: border-radius 0.2s var(--ease);
}
.main {
    padding: 0 16px 0 20px;
    border-radius: 20px 6px 6px 20px;
}
.more {
    display: grid;
    place-items: center;
    width: 40px;
    padding: 0;
    border-radius: 6px 20px 20px 6px;
}
/* M3 split button: the trailing part rounds fully while its menu is open */
.more.open {
    border-radius: 20px;
}
.main:disabled,
.more:disabled {
    opacity: 0.38;
    cursor: default;
}
.more .ms {
    transition: rotate 0.25s var(--ease);
}
.more.open .ms {
    rotate: 180deg;
}
.menu {
    position: absolute;
    top: calc(100% + 8px);
    right: 0;
    z-index: 30;
    min-width: 240px;
    max-width: calc(100vw - 32px);
    padding: 8px 0;
    border-radius: 16px;
    background: var(--sch);
    box-shadow: 0 6px 20px color-mix(in srgb, var(--stage) 50%, transparent);
    transform-origin: top right;
}
.item {
    display: flex;
    align-items: center;
    gap: 12px;
    width: 100%;
    min-height: 48px;
    padding: 8px 16px;
    border: none;
    background: none;
    color: var(--on-surface);
    font: inherit;
    font-size: 14px;
    font-weight: 500;
    text-align: left;
    cursor: pointer;
}
.item:disabled {
    opacity: 0.38;
    cursor: default;
}
.item .ms {
    color: var(--on-sv);
}
.txt {
    display: flex;
    flex-direction: column;
    gap: 2px;
}
.hint {
    color: var(--on-sv);
    font-size: 12px;
    font-weight: 400;
}
.menu-enter-active,
.menu-leave-active {
    transition:
        opacity 0.15s var(--ease),
        scale 0.2s var(--ease-decel);
}
.menu-enter-from,
.menu-leave-to {
    opacity: 0;
    scale: 0.92;
}
</style>
