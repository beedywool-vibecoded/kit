<script setup lang="ts">
// The editor's scrubber, like Google Photos': a ruler of ticks that slides under a fixed needle in the
// middle, the value's name and number once above it, centred. The ticks between the resting value
// (0, or the lower end) and the value are in --primary, a dot marks the resting value. A drag moves
// the ruler (a finger only once it goes sideways, so a vertical swipe still scrolls), the wheel and
// the keys step it (arrows, Page Up/Down by a tenth, Home/End), a double tap or the reset button
// puts it back to rest. `update:modelValue` all along, `change` once let go (one undo step); `hold`
// while a drag or the wheel moves it (what follows it stays live then, no settling motion).
import { computed, inject, onBeforeUnmount, ref, watch } from 'vue';
import Icon from './Icon.vue';
import { dialRest, dialScale, dragDial, keyDial, MAJOR_EVERY, niceTick, TICK_PX } from '../lib/editorScrub';
import { READOUT } from '../lib/editorTheme';
import { kt } from '../lib/kitText';

const model = defineModel<number>({ required: true });
const props = withDefaults(
    defineProps<{
        min?: number;
        max?: number;
        step?: number;
        /** the value's name, shown above the ruler */
        label: string;
        format?: (v: number) => string;
        /** units between two small ticks (a round size by default) */
        tick?: number;
        /** show the button that puts it back to rest */
        resettable?: boolean;
        /** nothing to set for now: the number over the picture goes (edge to edge) */
        off?: boolean;
    }>(),
    { min: 0, max: 100, step: 1, format: (v: number) => String(Math.round(v)), tick: 0, resettable: true }
);
const emit = defineEmits<{ change: [v: number]; hold: [on: boolean] }>();

// Edge to edge, the name and the number stand large over the picture (MediaEditor's `edge`)
const readout = inject(READOUT, null);

const tickSize = computed(() => props.tick || niceTick(props.min, props.max));
const scale = computed(() => dialScale(props.min, props.max, tickSize.value));
const rest = computed(() => dialRest(props.min, props.max));
const px = (v: number) => (v - props.min) / scale.value.unitsPerPx;
// The ticks sit on round values: the first one after `min`
const tickOffset = computed(() => {
    const t = tickSize.value;
    return px(Math.ceil(props.min / t - 1e-9) * t);
});
const majorOffset = computed(() => {
    const t = tickSize.value * MAJOR_EVERY;
    return px(Math.ceil(props.min / t - 1e-9) * t);
});
const lo = computed(() => px(Math.min(model.value, rest.value)));
const hi = computed(() => px(Math.max(model.value, rest.value)));
const vars = computed(() => ({
    '--w': `${scale.value.width}px`,
    '--at': `${px(model.value)}px`,
    '--rest': `${px(rest.value)}px`,
    '--lo': `${lo.value}px`,
    '--fw': `${hi.value - lo.value}px`,
    '--t0': `${tickOffset.value}px`,
    '--m0': `${majorOffset.value}px`,
    '--tp': `${TICK_PX}px`,
    '--mp': `${TICK_PX * MAJOR_EVERY}px`,
}));
const atRest = computed(() => Math.abs(model.value - rest.value) < 1e-9);

const held = ref(false);
watch(held, (on) => emit('hold', on));
let from: { x: number; y: number; v: number } | null = null;
let pending = false;
function down(e: PointerEvent) {
    if (e.button > 0) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    from = { x: e.clientX, y: e.clientY, v: model.value };
    pending = e.pointerType === 'touch';
    if (!pending) held.value = true;
}
function move(e: PointerEvent) {
    if (!from) return;
    if (pending) {
        const dx = Math.abs(e.clientX - from.x);
        if (dx < 6 || dx < Math.abs(e.clientY - from.y)) return;
        pending = false;
        held.value = true;
        // From here, not from where the finger landed: no jump
        from = { x: e.clientX, y: e.clientY, v: model.value };
    }
    if (!held.value) return;
    const v = dragDial(from.v, e.clientX - from.x, scale.value.unitsPerPx, props.min, props.max, props.step);
    if (v !== model.value) model.value = v;
}
function up() {
    const was = held.value;
    from = null;
    pending = false;
    held.value = false;
    if (was) emit('change', model.value);
}
function reset() {
    if (atRest.value) return;
    model.value = rest.value;
    emit('change', model.value);
}
function key(e: KeyboardEvent) {
    const v = keyDial(model.value, e.key, props.min, props.max, props.step);
    if (v === null) return;
    e.preventDefault();
    model.value = v;
    emit('change', v);
}
// The wheel (or a trackpad's sideways swipe) steps it; one undo step once it stops
let wheelTimer = 0;
function wheel(e: WheelEvent) {
    const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    if (!d) return;
    e.preventDefault();
    const v = dragDial(model.value, -d * 0.5, scale.value.unitsPerPx, props.min, props.max, props.step);
    if (v === model.value) return;
    if (!wheelTimer) emit('hold', true);
    model.value = v;
    clearTimeout(wheelTimer);
    wheelTimer = window.setTimeout(() => {
        wheelTimer = 0;
        emit('hold', false);
        emit('change', model.value);
    }, 300);
}
onBeforeUnmount(() => {
    if (wheelTimer) emit('hold', false);
    clearTimeout(wheelTimer);
    if (held.value) emit('hold', false);
});
</script>

<template>
    <div class="dial-wrap">
        <Teleport v-if="readout" :to="readout">
            <span class="big" :class="{ rest: atRest, off }" aria-hidden="true"
                ><span class="big-num">{{ format(model) }}</span><span class="big-name">{{ label }}</span></span
            >
        </Teleport>
        <div v-else class="head">
            <span class="mid"
                ><span class="name">{{ label }}</span
                ><span class="num" :class="{ moved: !atRest }">{{ format(model) }}</span></span
            >
            <button
                v-if="resettable"
                v-tip="kt('edReset')"
                type="button"
                class="ed-ib small-ib st reset"
                :class="{ hide: atRest }"
                :aria-label="kt('edResetWhat', label.toLowerCase())"
                :tabindex="atRest ? -1 : 0"
                :aria-hidden="atRest"
                @click="reset"
            >
                <Icon name="reset" :size="18" />
            </button>
        </div>
        <div
            class="dial"
            :class="{ held }"
            role="slider"
            tabindex="0"
            :aria-label="label"
            :aria-valuemin="min"
            :aria-valuemax="max"
            :aria-valuenow="model"
            :aria-valuetext="format(model)"
            :style="vars"
            @pointerdown="down"
            @pointermove="move"
            @pointerup="up"
            @pointercancel="up"
            @lostpointercapture="up"
            @keydown="key"
            @dblclick="reset"
            @wheel="wheel"
        >
            <div class="ruler" aria-hidden="true">
                <span class="ticks" />
                <span class="ticks fill" />
                <span class="rest" />
            </div>
            <span class="needle" aria-hidden="true" />
        </div>
        <button
            v-if="readout && resettable"
            v-tip="kt('edReset')"
            type="button"
            class="ed-ib small-ib st reset over"
            :class="{ hide: atRest }"
            :aria-label="kt('edResetWhat', label.toLowerCase())"
            :tabindex="atRest ? -1 : 0"
            :aria-hidden="atRest"
            @click="reset"
        >
            <Icon name="reset" :size="18" />
        </button>
    </div>
</template>

<style scoped>
.dial-wrap {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
}
/* Over the picture: the number large, its name under it */
.big {
    transition: opacity 0.2s var(--ease);
    position: absolute;
    inset: auto 0 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 2px;
    color: var(--on-stage);
    text-shadow: 0 1px 10px rgb(0 0 0 / 0.55);
    animation: big-in 0.25s var(--ease) both;
}
.big.off {
    opacity: 0;
}
.big-num {
    font-size: 44px;
    font-weight: 500;
    line-height: 1;
    font-variant-numeric: tabular-nums;
}
.big-name {
    font-size: 14px;
    font-weight: 600;
}
@keyframes big-in {
    from {
        opacity: 0;
        translate: 0 6px;
    }
}
.dial-wrap:has(.over) {
    position: relative;
}
.reset.over {
    position: absolute;
    right: 0;
    top: 4px;
}
/* The name and the number, centred over the needle; the reset button on the right doesn't move them */
.head {
    display: grid;
    grid-template-columns: 40px 1fr 40px;
    align-items: center;
    height: 40px;
}
.mid {
    grid-column: 2;
    display: flex;
    justify-content: center;
    align-items: baseline;
    gap: 8px;
    min-width: 0;
    white-space: nowrap;
}
.name {
    color: var(--on-sv);
    font-size: 14px;
    font-weight: 500;
}
.num {
    color: var(--on-surface);
    font-size: 14px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    transition: color 0.2s var(--ease);
}
.num.moved {
    color: var(--primary);
}
.reset {
    grid-column: 3;
    justify-self: center;
    transition: opacity 0.2s var(--ease);
}
.reset.hide {
    opacity: 0;
    pointer-events: none;
}
.dial {
    position: relative;
    height: 48px;
    overflow: hidden;
    border-radius: 12px;
    touch-action: pan-y;
    cursor: grab;
    outline: none;
    user-select: none;
    -webkit-user-select: none;
    /* Its sides fade: the ruler goes on past them */
    -webkit-mask-image: linear-gradient(to right, transparent, #000 25%, #000 75%, transparent);
    mask-image: linear-gradient(to right, transparent, #000 25%, #000 75%, transparent);
}
.dial.held {
    cursor: grabbing;
}
.dial:focus-visible {
    -webkit-mask-image: none;
    mask-image: none;
    outline: 2px solid var(--primary);
    outline-offset: -2px;
}
/* The ruler: its value under the needle (the middle); it glides back after a reset */
.ruler {
    position: absolute;
    top: 0;
    bottom: 0;
    left: 50%;
    width: var(--w);
    translate: calc(-1 * var(--at)) 0;
    transition: translate 0.3s var(--ease-decel);
}
.held .ruler {
    transition: none;
}
.ticks {
    position: absolute;
    top: 0;
    bottom: 0;
    left: 0;
    width: 100%;
    --tick: color-mix(in srgb, var(--on-surface) 45%, transparent);
    background-image:
        linear-gradient(to right, var(--tick) 0 2px, transparent 2px),
        linear-gradient(to right, var(--tick) 0 1px, transparent 1px);
    background-size:
        var(--mp) 20px,
        var(--tp) 10px;
    background-position:
        calc(var(--m0) - 0.5px) 50%,
        var(--t0) 50%;
    background-repeat: repeat-x;
}
/* The same ticks, in the accent, from rest to the value */
.ticks.fill {
    left: var(--lo);
    width: var(--fw);
    --tick: var(--primary);
    background-position:
        calc(var(--m0) - var(--lo) - 0.5px) 50%,
        calc(var(--t0) - var(--lo)) 50%;
}
.rest {
    position: absolute;
    left: var(--rest);
    bottom: 6px;
    width: 4px;
    height: 4px;
    translate: -50% 0;
    border-radius: 2px;
    background: var(--on-surface);
}
.needle {
    position: absolute;
    left: 50%;
    top: 8px;
    bottom: 8px;
    width: 3px;
    translate: -50% 0;
    border-radius: 2px;
    background: var(--primary);
}
</style>
