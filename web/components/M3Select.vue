<script setup lang="ts" generic="T extends string">
// M3 exposed dropdown menu. Replaces <select>, whose popup is drawn by the browser.
// Keyboard: arrows move, Enter or Space picks, Escape closes, letters jump.
// `searchable`: a search field at the top of the menu for long lists (currencies…).
// The open list is a popover (top layer): drawn above any dialog and its bars, never clipped or
// scrolled inside it, placed against the field and kept there while things scroll (Stash, Forge
// and VPS-Admin each hit the clipping). On a touch screen the search field waits to be tapped:
// focusing it would bring the keyboard up over the list.
// The field's look follows the CSS variables --select-bg (default --sch) and --select-height
// (default 56 px min), so an app whose text fields sit one step up can match them.
// `placeholder`: shown in the field, in on-surface-variant, while no option matches the value (a
// choice that starts empty); the label stays above it as it does above a value (M3).
import { computed, nextTick, onBeforeUnmount, ref } from 'vue';
import { kt } from '../lib/kitText';
import Icon from './Icon.vue';

export interface Option<V> {
    value: V;
    label: string;
    hint?: string;
    // Shown at 38 % and not pickable: a choice the server doesn't offer right now (its hint says why)
    disabled?: boolean;
}

const model = defineModel<T>({ required: true });
const props = defineProps<{
    options: Option<T>[];
    label: string;
    disabled?: boolean;
    searchable?: boolean;
    /** A 40 px tonal pill for a toolbar: the label is read out, not shown */
    compact?: boolean;
    /** Shown while nothing is chosen (the value matches no option) */
    placeholder?: string;
}>();
const query = ref('');
const search = ref<HTMLInputElement>();
// Options shown: all, or those containing the search text (label, hint or value)
const shown = computed(() => {
    const q = query.value.trim().toLowerCase();
    if (!q) return props.options;
    return props.options.filter((o) => `${o.value} ${o.label} ${o.hint ?? ''}`.toLowerCase().includes(q));
});

const open = ref(false);
const active = ref(0);
const root = ref<HTMLElement>();
const list = ref<HTMLElement>();
const id = `sel-${Math.random().toString(36).slice(2, 8)}`;
const current = computed(() => props.options.find((o) => o.value === model.value));

// Scrolls the list itself (never the page) to the active option
function reveal() {
    const l = list.value;
    const el = l?.querySelector<HTMLElement>(`[data-i="${active.value}"]`);
    if (!l || !el) return;
    if (el.offsetTop < l.scrollTop) l.scrollTop = el.offsetTop;
    else if (el.offsetTop + el.offsetHeight > l.scrollTop + l.clientHeight)
        l.scrollTop = el.offsetTop + el.offsetHeight - l.clientHeight;
}
const up = ref(false);
// The menu is at least as wide as the field and grows to fit its longest option (up to 320 px), one
// line each; it's then nudged sideways to stay 16 px inside the screen.
const EDGE = 16;
const place = ref<Record<string, string>>({});
// Options whose label is cut (ellipsis): their full name in a tooltip
const cut = ref(new Set<number>());
/** Where the list goes: under the field, or above it when there's more room there */
function position() {
    const r = root.value?.getBoundingClientRect();
    if (!r) return;
    // The field scrolled out of sight: the list would float over something else
    if (r.bottom < 0 || r.top > window.innerHeight) return hide();
    // the layout width: on a phone, innerWidth grows with whatever sticks out (this menu, before it moves)
    const vw = document.documentElement.clientWidth;
    const below = window.innerHeight - r.bottom - 12;
    const above = r.top - 12;
    up.value = below < 240 && above > below;
    let left = r.left;
    const l = list.value;
    if (l) {
        const w = l.offsetWidth;
        // Too wide for the room on the right: its right edge on the field's (or the screen's margin)
        if (left + w > vw - EDGE) left = Math.max(EDGE, Math.min(r.right, vw - EDGE) - w);
        else if (left < EDGE) left = EDGE;
    }
    place.value = {
        left: `${left}px`,
        minWidth: `${r.width}px`,
        maxHeight: `${Math.max(120, Math.min(320, up.value ? above : below))}px`,
        ...(up.value ? { bottom: `${window.innerHeight - r.top + 4}px` } : { top: `${r.bottom + 4}px` }),
    };
}
function measureCut() {
    const l = list.value;
    if (!l) return;
    cut.value = new Set(
        [...l.querySelectorAll<HTMLElement>('.opt-label')]
            .filter((e) => e.scrollWidth > e.clientWidth + 1)
            .map((e) => Number(e.closest<HTMLElement>('[data-i]')?.dataset.i))
    );
}
const coarse = () => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
async function show() {
    if (props.disabled) return;
    position();
    open.value = true;
    query.value = '';
    active.value = Math.max(
        0,
        shown.value.findIndex((o) => o.value === model.value)
    );
    document.addEventListener('pointerdown', outside, true);
    window.addEventListener('scroll', position, true);
    window.addEventListener('resize', position);
    await nextTick();
    // Into the top layer, above an open dialog (shown after it); without popover support it stays
    // fixed in place, as before
    const l = list.value as (HTMLElement & { showPopover?: () => void }) | undefined;
    if (l?.showPopover && !l.matches(':popover-open')) l.showPopover();
    // Now that its width is known: nudged inside the screen
    position();
    measureCut();
    if (props.searchable && !coarse()) search.value?.focus({ preventScroll: true });
    reveal();
}
function hide() {
    open.value = false;
    query.value = '';
    document.removeEventListener('pointerdown', outside, true);
    window.removeEventListener('scroll', position, true);
    window.removeEventListener('resize', position);
}
function outside(e: Event) {
    if (!root.value?.contains(e.target as Node)) hide();
}
function pick(i: number) {
    const o = shown.value[i];
    if (o?.disabled) return;
    if (o) model.value = o.value;
    hide();
}
function move(d: number) {
    const n = shown.value.length;
    if (!n) return;
    // Skips the options that can't be picked
    for (let k = 0; k < n; k++) {
        active.value = (active.value + d + n) % n;
        if (!shown.value[active.value]?.disabled) break;
    }
    nextTick(reveal);
}
function onKey(e: KeyboardEvent) {
    if (props.disabled) return;
    if (!open.value) {
        if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) {
            e.preventDefault();
            show();
        }
        return;
    }
    if (e.key === 'ArrowDown') move(1);
    else if (e.key === 'ArrowUp') move(-1);
    else if (e.key === 'Home') active.value = 0;
    else if (e.key === 'End') active.value = shown.value.length - 1;
    else if (e.key === 'Enter' || (e.key === ' ' && !props.searchable)) pick(active.value);
    else if (e.key === 'Escape') {
        // Only the menu closes, not the dialog it sits in
        e.preventDefault();
        e.stopPropagation();
        return hide();
    } else if (e.key === 'Tab') return hide();
    else if (props.searchable)
        return; // letters go into the search field
    else if (e.key.length === 1) {
        const i = props.options.findIndex(
            (o, j) => j > active.value && o.label.toLowerCase().startsWith(e.key.toLowerCase())
        );
        const k = i >= 0 ? i : props.options.findIndex((o) => o.label.toLowerCase().startsWith(e.key.toLowerCase()));
        if (k >= 0) active.value = k;
        return;
    } else return;
    e.preventDefault();
}
onBeforeUnmount(hide);
</script>

<template>
    <div ref="root" class="select" :class="{ open, disabled }">
        <button
            type="button"
            class="field-btn st"
            :class="{ compact }"
            role="combobox"
            :aria-expanded="open"
            :aria-controls="id"
            :aria-activedescendant="open ? `${id}-${active}` : undefined"
            :aria-label="label"
            :disabled="disabled"
            @click="open ? hide() : show()"
            @keydown="onKey"
        >
            <span v-if="!compact" class="lbl">{{ label }}</span>
            <span class="val" :class="{ ph: !current && placeholder }">{{ current?.label ?? placeholder ?? '' }}</span>
            <Icon name="chevron" :size="20" class="chev" />
        </button>
        <Transition name="menu">
            <ul
                v-if="open"
                :id="id"
                ref="list"
                popover="manual"
                class="menu"
                :class="{ up, searchable }"
                :style="place"
                role="listbox"
                :aria-label="label"
            >
                <li v-if="searchable" class="search" role="presentation">
                    <Icon name="search" :size="18" />
                    <input
                        ref="search"
                        v-model="query"
                        :placeholder="kt('searchIn', label.toLowerCase())"
                        :aria-label="kt('searchIn', label.toLowerCase())"
                        autocomplete="off"
                        @input="active = 0"
                        @keydown="onKey"
                    />
                </li>
                <li v-if="searchable && !shown.length" class="empty" role="presentation">{{ kt('noMatch') }}</li>
                <li
                    v-for="(o, i) in shown"
                    :id="`${id}-${i}`"
                    :key="o.value"
                    :data-i="i"
                    role="option"
                    class="opt"
                    :class="{ active: i === active, sel: o.value === model, off: o.disabled }"
                    :aria-selected="o.value === model"
                    :aria-disabled="o.disabled || undefined"
                    @pointerenter="active = i"
                    @click="pick(i)"
                >
                    <span class="grow">
                        <span v-tip="cut.has(i) ? o.label : ''" class="opt-label">{{ o.label }}</span>
                        <span v-if="o.hint" class="opt-hint">{{ o.hint }}</span>
                    </span>
                    <Icon v-if="o.value === model" name="check" :size="18" />
                </li>
            </ul>
        </Transition>
    </div>
</template>

<style scoped>
.opt.off {
    opacity: 0.38;
    cursor: default;
}
.select {
    position: relative;
}
/* An open field sits above its neighbours (matters only without popover support) */
.select.open {
    z-index: 40;
}
.field-btn {
    display: grid;
    grid-template-columns: 1fr auto;
    align-items: center;
    width: 100%;
    min-height: var(--select-height, 56px);
    padding: 8px 12px 8px 16px;
    border: none;
    border-bottom: 2px solid var(--on-sv);
    border-radius: 12px 12px 4px 4px;
    background: var(--select-bg, var(--sch));
    color: var(--on-surface);
    text-align: left;
    transition: border-color 0.2s var(--ease);
}
.field-btn.compact {
    min-height: 40px;
    padding: 0 8px 0 14px;
    border-bottom: none;
    border-radius: 20px;
    background: var(--secc);
    color: var(--on-secc);
}
.field-btn.compact .val {
    font-size: 14px;
    font-weight: 600;
}
.field-btn.compact .chev {
    grid-row: 1;
    color: inherit;
}
.open .field-btn,
.field-btn:focus-visible {
    border-bottom-color: var(--primary);
    outline: none;
}
.field-btn.compact:focus-visible {
    outline: 3px solid var(--primary);
    outline-offset: 2px;
}
.lbl {
    grid-column: 1;
    font-size: 12px;
    font-weight: 500;
    color: var(--primary);
}
.lbl,
.val {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.val {
    grid-column: 1;
    font-size: 15px;
}
.val.ph {
    color: var(--on-sv);
}
.chev {
    grid-column: 2;
    grid-row: 1 / span 2;
    color: var(--on-sv);
    transition: rotate 0.25s var(--ease);
}
.open .chev {
    rotate: 180deg;
}
.menu {
    /* In the top layer (popover): placed by position() against the field, in the viewport; the
       popover's own centring, frame and colours undone */
    position: fixed;
    inset: auto;
    z-index: 30;
    width: max-content;
    max-width: min(320px, calc(100vw - 32px));
    overflow-y: auto;
    margin: 0;
    border: none;
    color: inherit;
    padding: 8px 0;
    list-style: none;
    border-radius: 16px;
    background: var(--schh);
    box-shadow:
        0 2px 6px rgba(0, 0, 0, 0.25),
        0 8px 24px rgba(0, 0, 0, 0.3);
    transform-origin: top center;
}
.menu.up {
    transform-origin: bottom center;
}
.opt {
    display: flex;
    align-items: center;
    gap: 12px;
    min-height: 48px;
    padding: 6px 16px;
    cursor: pointer;
    font-size: 15px;
}
.opt.active {
    background: color-mix(in srgb, var(--on-surface) 8%, transparent);
}
.opt.sel {
    color: var(--primary);
}
.grow {
    min-width: 0;
}
.opt-label,
.opt-hint {
    display: block;
}
/* One line per option: a long name ends in an ellipsis, its tooltip gives it whole */
.opt-label {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.opt-hint {
    font-size: 12px;
    color: var(--on-sv);
}
.menu-enter-active {
    transition:
        opacity 0.15s,
        scale 0.25s var(--ease-decel);
}
.menu-leave-active {
    transition: opacity 0.1s;
}
.menu-enter-from {
    opacity: 0;
    scale: 1 0.8;
}
.menu-leave-to {
    opacity: 0;
}
.disabled {
    opacity: 0.5;
}
.menu.searchable {
    width: min(280px, calc(100vw - 32px));
}
/* The search stays at the top of the menu while it scrolls */
.search {
    position: sticky;
    top: -8px;
    z-index: 1;
    display: flex;
    align-items: center;
    gap: 8px;
    margin: -8px 0 4px;
    padding: 10px 14px;
    background: inherit;
    border-bottom: 1px solid var(--outline-v);
    color: var(--on-sv);
}
.search input {
    flex: 1;
    min-width: 0;
    border: none;
    outline: none;
    background: none;
    font-size: 14px;
    color: var(--on-surface);
}
.empty {
    padding: 10px 16px;
    color: var(--on-sv);
    font-size: 14px;
}
</style>
