<script setup lang="ts">
// M3 Expressive slider: a 16 px track split at the handle (active in primary, inactive in secondary
// container, a stop dot at the end) and a 4 × 44 px bar handle that narrows while dragged. Replaces
// <input type="range">, whose look is the browser's. The handle is the `role="slider"`: arrows and
// Page Up/Down step it, Home/End go to the ends, `valueText` is read out. v-model follows every move;
// `change` fires once a drag or a key press settles (for writes that shouldn't run on every pixel).
// While dragged it shows its own value, so the handle stays under the pointer even when the model
// comes back late or not at all (a seek bar: `:model-value="time" @change="seek"`, Cadence).
// A finger that starts a vertical swipe scrolls the page and leaves the value alone (Stash).
// `format`: the value in a bubble above the handle while dragged or focused (and read out when no
// `valueText` is given). `gradient`: a CSS gradient drawn as the whole track instead of filled and
// empty, for values whose meaning is a colour (white balance, hue: Lights).
//
// A thinner slider in one app (Cadence's player language) sets these on the slider or an ancestor:
// --slider-height (the touch target, 44px), --slider-track (16px), --slider-handle (44px tall) and
// --slider-handle-width (4px; half of it while dragged), --slider-gap (air beside the handle, 6px),
// --slider-inactive (the empty part, var(--secc)) and --slider-stop (the end dot, var(--primary)).
import { computed, ref } from 'vue';

const model = defineModel<number>({ required: true });
const props = withDefaults(
    defineProps<{
        min?: number;
        max?: number;
        step?: number;
        disabled?: boolean;
        /** The accessible name when no visible label points at it */
        label?: string;
        /** The id of a visible label */
        labelledby?: string;
        /** What a screen reader says for the value ("60 %") */
        valueText?: string;
        format?: (v: number) => string;
        gradient?: string;
    }>(),
    {
        min: 0,
        max: 100,
        step: 1,
        label: undefined,
        labelledby: undefined,
        valueText: undefined,
        format: undefined,
        gradient: undefined,
    }
);
const emit = defineEmits<{ change: [value: number] }>();

const track = ref<HTMLElement>();
const handle = ref<HTMLElement>();
const dragging = ref(false);
// The value under the pointer while dragging; null otherwise (the model is shown)
const draft = ref<number | null>(null);
const shown = computed(() => draft.value ?? model.value);
// A finger down: it may be starting to scroll the page (or the dialog). The value moves only once
// it goes sideways, or on a tap; a vertical swipe is the browser's (touch-action: pan-y)
let pending: { x: number; y: number } | null = null;

const clamp = (v: number) => Math.min(props.max, Math.max(props.min, v));
const frac = computed(() => (props.max > props.min ? (clamp(shown.value) - props.min) / (props.max - props.min) : 0));
const spoken = computed(() => props.valueText ?? props.format?.(shown.value));

function snap(v: number): number {
    const n = Math.round((v - props.min) / props.step) * props.step + props.min;
    // Rounds away float dust (0.1 + 0.2) so the value matches the step's decimals
    return clamp(Number(n.toFixed(6)));
}
function set(v: number, commit: boolean) {
    const n = snap(v);
    if (dragging.value) draft.value = n;
    if (n !== model.value) model.value = n;
    if (commit) emit('change', n);
}
function fromX(x: number): number {
    const r = track.value!.getBoundingClientRect();
    const f = r.width ? Math.min(1, Math.max(0, (x - r.left) / r.width)) : 0;
    return props.min + f * (props.max - props.min);
}

function start(x: number) {
    dragging.value = true;
    handle.value?.focus({ preventScroll: true });
    set(fromX(x), false);
}
function down(e: PointerEvent) {
    if (props.disabled || e.button !== 0) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    if (e.pointerType === 'touch') {
        pending = { x: e.clientX, y: e.clientY };
        return;
    }
    start(e.clientX);
    e.preventDefault();
}
function move(e: PointerEvent) {
    if (pending) {
        const dx = Math.abs(e.clientX - pending.x);
        if (dx < 6 || dx < Math.abs(e.clientY - pending.y)) return;
        pending = null;
        start(e.clientX);
        return;
    }
    if (dragging.value) set(fromX(e.clientX), false);
}
function end(commit: boolean) {
    if (!dragging.value) return;
    const v = draft.value ?? model.value;
    dragging.value = false;
    draft.value = null;
    if (commit) emit('change', v);
}
function up(e: PointerEvent) {
    if (pending) {
        // A tap: the value goes where the finger was
        pending = null;
        start(e.clientX);
    }
    end(true);
}
// The browser took the gesture (a scroll): whatever was dragged so far still counts
function cancel() {
    pending = null;
    end(true);
}
function key(e: KeyboardEvent) {
    if (props.disabled) return;
    const big = Math.max(props.step, Math.round((props.max - props.min) / 10 / props.step) * props.step);
    const by: Record<string, number> = {
        ArrowRight: props.step,
        ArrowUp: props.step,
        ArrowLeft: -props.step,
        ArrowDown: -props.step,
        PageUp: big,
        PageDown: -big,
    };
    if (e.key === 'Home') set(props.min, true);
    else if (e.key === 'End') set(props.max, true);
    else if (e.key in by) set(model.value + by[e.key]!, true);
    else return;
    e.preventDefault();
}
</script>

<template>
    <div
        class="m3-slider"
        :class="{ disabled, dragging }"
        :style="{ '--f': frac }"
        @pointerdown="down"
        @pointermove="move"
        @pointerup="up"
        @pointercancel="cancel"
    >
        <div ref="track" class="track">
            <span v-if="gradient" class="full" :style="{ background: gradient }" />
            <template v-else>
                <span class="active" />
                <span class="inactive" />
                <span v-if="frac < 1" class="stop" />
            </template>
            <span
                ref="handle"
                class="handle"
                role="slider"
                :tabindex="disabled ? -1 : 0"
                aria-orientation="horizontal"
                :aria-valuemin="min"
                :aria-valuemax="max"
                :aria-valuenow="shown"
                :aria-valuetext="spoken"
                :aria-label="labelledby ? undefined : label"
                :aria-labelledby="labelledby"
                :aria-disabled="disabled || undefined"
                @keydown="key"
            >
                <span v-if="format" class="bubble" aria-hidden="true">{{ format(shown) }}</span>
            </span>
        </div>
    </div>
</template>

<style scoped>
.m3-slider {
    /* the handle's half width, so it stays inside at both ends */
    padding: 0 2px;
    min-width: 0;
    touch-action: pan-y;
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
}
.m3-slider.disabled {
    opacity: 0.38;
    cursor: default;
    pointer-events: none;
}
.track {
    position: relative;
    height: var(--slider-height, 44px);
}
/* Air on each side of the handle */
.active,
.inactive {
    position: absolute;
    top: calc((var(--slider-height, 44px) - var(--slider-track, 16px)) / 2);
    height: var(--slider-track, 16px);
}
.active {
    left: 0;
    width: max(0px, calc(var(--f) * 100% - var(--slider-gap, 6px)));
    border-radius: calc(var(--slider-track, 16px) / 2) 2px 2px calc(var(--slider-track, 16px) / 2);
    background: var(--primary);
}
.inactive {
    right: 0;
    width: max(0px, calc((1 - var(--f)) * 100% - var(--slider-gap, 6px)));
    border-radius: 2px calc(var(--slider-track, 16px) / 2) calc(var(--slider-track, 16px) / 2) 2px;
    background: var(--slider-inactive, var(--secc));
}
.stop {
    position: absolute;
    top: calc((var(--slider-height, 44px) - 4px) / 2);
    right: calc((var(--slider-track, 16px) - 4px) / 2);
    width: 4px;
    height: 4px;
    border-radius: 50%;
    background: var(--slider-stop, var(--primary));
}
.handle {
    position: absolute;
    top: calc((var(--slider-height, 44px) - var(--slider-handle, 44px)) / 2);
    left: calc(var(--f) * 100%);
    width: var(--slider-handle-width, 4px);
    height: var(--slider-handle, 44px);
    translate: -50% 0;
    border-radius: 2px;
    background: var(--primary);
    outline: none;
}
.dragging .handle {
    width: calc(var(--slider-handle-width, 4px) / 2);
}
.handle:focus-visible {
    outline: 3px solid var(--primary);
    outline-offset: 3px;
}
.full {
    position: absolute;
    top: calc((var(--slider-height, 44px) - var(--slider-track, 16px)) / 2);
    left: 0;
    right: 0;
    height: var(--slider-track, 16px);
    border-radius: calc(var(--slider-track, 16px) / 2);
    box-shadow: inset 0 0 0 1px var(--outline-v);
}
/* On a gradient the handle needs a ring of the surface to read against any colour */
.full ~ .handle {
    box-shadow: 0 0 0 2px var(--slider-ring, var(--surface));
}
.bubble {
    position: absolute;
    bottom: calc(100% + 6px);
    left: 50%;
    translate: -50% 4px;
    min-width: 36px;
    padding: 6px 10px;
    /* Its box is the 4 px handle: without this "10 min" breaks over two lines */
    white-space: nowrap;
    border-radius: 12px;
    background: var(--on-surface);
    color: var(--surface);
    font-size: 13px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    text-align: center;
    opacity: 0;
    pointer-events: none;
}
.dragging .bubble,
.handle:focus-visible .bubble {
    opacity: 1;
    translate: -50% 0;
}
@media (prefers-reduced-motion: no-preference) {
    .handle {
        transition:
            width 0.15s var(--ease),
            height 0.15s var(--ease),
            top 0.15s var(--ease);
    }
    .bubble {
        transition:
            opacity 0.15s var(--ease),
            translate 0.15s var(--ease);
    }
}
</style>
