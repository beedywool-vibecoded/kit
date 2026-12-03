<script setup lang="ts">
// M3 overflow menu: an icon button that opens a list of actions under it. The list is a popover
// (top layer) placed with `position: fixed` from the button's box, so a scrolling or clipped parent
// (a dialog's body on a phone) never cuts it and a bottom bar never covers it; it opens upwards
// when there's no room below and stays inside the screen.
// `text` (+ `icon`): a tonal button with that label instead of the ⋮ icon button (an "Add" menu at
// the bottom of a dialog); `start` lines the list up with the button's left edge instead of its
// right. `show()` is exposed: something else (a long press on a tile) can open the same menu.
import { nextTick, onBeforeUnmount, ref } from 'vue';
import { kt } from '../lib/kitText';
import Icon, { type IconName } from './Icon.vue';

export interface MenuItem {
    label: string;
    icon: IconName;
    danger?: boolean;
    disabled?: boolean;
    run: () => void;
}
const props = defineProps<{
    items: MenuItem[];
    label?: string;
    text?: string;
    icon?: IconName;
    start?: boolean;
    disabled?: boolean;
}>();

const open = ref(false);
const root = ref<HTMLElement>();
const btn = ref<HTMLButtonElement>();
const list = ref<HTMLElement>();
const place = ref<Record<string, string>>({});
const up = ref(false);
// 16 px inside the screen, like the select's menu
const EDGE = 16;
function position() {
    const b = btn.value?.getBoundingClientRect();
    const m = list.value;
    if (!b || !m) return;
    const h = m.offsetHeight;
    const w = m.offsetWidth;
    const vh = window.innerHeight;
    // the layout width: on a phone, innerWidth grows with whatever sticks out
    const vw = document.documentElement.clientWidth;
    up.value = b.bottom + 4 + h > vh - EDGE && b.top - 4 - h >= EDGE;
    const top = up.value ? b.top - 4 - h : Math.min(b.bottom + 4, Math.max(EDGE, vh - EDGE - h));
    const left = Math.min(Math.max(EDGE, props.start ? b.left : b.right - w), vw - EDGE - w);
    place.value = { top: `${top}px`, left: `${left}px`, maxHeight: `${vh - 2 * EDGE}px` };
}
// Scrolling under it would leave it floating: it closes, like a native menu
function onScroll(e: Event) {
    if (list.value && e.target instanceof Node && list.value.contains(e.target)) return;
    hide();
}
function outside(e: Event) {
    if (!root.value?.contains(e.target as Node)) hide();
}
function onKey(e: KeyboardEvent) {
    // Only the menu closes, not the dialog it sits in
    if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        hide();
    }
}
async function show() {
    open.value = true;
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', onKey, true);
    await nextTick();
    // Into the top layer, above an open dialog and the bottom bar; without popover support it
    // stays fixed in place, as before
    const l = list.value as (HTMLElement & { showPopover?: () => void }) | undefined;
    if (l?.showPopover && !l.matches(':popover-open')) l.showPopover();
    position();
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', hide);
    root.value?.querySelector<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')?.focus();
}
function hide() {
    open.value = false;
    document.removeEventListener('pointerdown', outside, true);
    document.removeEventListener('keydown', onKey, true);
    window.removeEventListener('scroll', onScroll, true);
    window.removeEventListener('resize', hide);
}
function pick(i: MenuItem) {
    hide();
    i.run();
}
onBeforeUnmount(hide);
defineExpose({ show, hide });
</script>

<template>
    <div ref="root" class="menu-host">
        <button
            v-if="text"
            ref="btn"
            type="button"
            class="btn btn-tonal st"
            :disabled="disabled"
            aria-haspopup="menu"
            :aria-expanded="open"
            @click="open ? hide() : show()"
        >
            <Icon :name="icon ?? 'plus'" :size="18" /> {{ text }}
        </button>
        <button
            v-else
            ref="btn"
            v-tip="label ?? kt('moreActions')"
            type="button"
            class="icon-btn st"
            :disabled="disabled"
            :aria-label="label ?? kt('moreActions')"
            aria-haspopup="menu"
            :aria-expanded="open"
            @click="open ? hide() : show()"
        >
            <Icon name="more" />
        </button>
        <Transition name="menu">
            <div v-if="open" ref="list" popover="manual" class="menu" :class="{ up, start }" :style="place" role="menu">
                <button
                    v-for="i in items"
                    :key="i.label"
                    type="button"
                    role="menuitem"
                    class="item st"
                    :class="{ danger: i.danger }"
                    :disabled="i.disabled"
                    @click="pick(i)"
                >
                    <Icon :name="i.icon" :size="20" />
                    <span class="ellipsis">{{ i.label }}</span>
                </button>
            </div>
        </Transition>
    </div>
</template>

<style scoped>
.menu-host {
    position: relative;
    flex: none;
}
.menu {
    /* In the top layer (popover): the popover's own centring, frame and colours undone */
    position: fixed;
    inset: auto;
    margin: 0;
    border: none;
    color: inherit;
    z-index: 30;
    min-width: 220px;
    max-width: min(320px, calc(100vw - 32px));
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: 8px 0;
    border-radius: 16px;
    background: var(--sc);
    box-shadow: 0 6px 20px rgba(0, 0, 0, 0.3);
}
.item {
    display: flex;
    align-items: center;
    gap: 12px;
    width: 100%;
    height: 48px;
    padding: 0 16px;
    border: none;
    background: none;
    color: var(--on-surface);
    font-size: 14px;
    font-weight: 500;
    text-align: left;
    white-space: nowrap;
}
.item .ms {
    color: var(--on-sv);
}
.item.danger,
.item.danger .ms {
    color: var(--error);
}
.menu-enter-active,
.menu-leave-active {
    transition:
        opacity 0.15s var(--ease),
        scale 0.2s var(--ease-decel);
    transform-origin: top right;
}
.menu.up {
    transform-origin: bottom right;
}
.menu.start {
    transform-origin: top left;
}
.menu.up.start {
    transform-origin: bottom left;
}
.menu-enter-from,
.menu-leave-to {
    opacity: 0;
    scale: 0.92;
}
</style>
