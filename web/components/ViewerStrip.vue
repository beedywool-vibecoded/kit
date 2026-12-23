<script setup lang="ts">
// The strip of small pictures over the viewer's actions (MediaViewer): the
// neighbours either side of the one shown, which is wider and ringed. A tap goes to one; a drag scrubs:
// the strip follows the finger, the viewer shows each one passed (`scrub`, its thumbnail only), and on
// release it lands on the nearest, a flick carrying a little further (`pick`). Only what fits is drawn.
// Positions and a clip-path move, never a width. `first` and `last`: the part of the list it stays in
// (a post's own pictures). `before` and `after` name what a step past its ends goes to ("Next post", "Next
// page"): an arrow stands there, a tap on it goes (`leave`).
import { computed, onBeforeUnmount, ref } from 'vue';
import Icon from './Icon.vue';
import { reducedMotion, spring } from '../lib/motion';
import { kt } from '../lib/kitText';

const props = defineProps<{
    items: { poster?: string; src: string; kind: string; title?: string }[];
    index: number;
    first?: number;
    last?: number;
    before?: string | null;
    after?: string | null;
}>();
const emit = defineEmits<{ scrub: [n: number | null]; pick: [n: number]; leave: [d: 1 | -1] }>();

const PITCH = 36;
/** How much further than its neighbours' pitch the shown one pushes them */
const EXTRA = 16;
const el = ref<HTMLElement>();
/** Where the finger has the strip, in items (null: at rest on `index`) */
const at = ref<number | null>(null);
const lo = computed(() => props.first ?? 0);
const hi = computed(() => props.last ?? props.items.length - 1);
const clamp = (n: number) => Math.min(hi.value, Math.max(lo.value, n));
const cur = computed(() => (at.value === null ? props.index : clamp(Math.round(at.value))));
const REACH = 16;
const drawn = computed(() => {
    const out: number[] = [];
    for (let n = Math.max(lo.value, cur.value - REACH); n <= Math.min(hi.value, cur.value + REACH); n++) out.push(n);
    return out;
});
const { easing, duration } = spring('defaultSpatial');
const vars = computed(() => ({
    '--ease-sp': easing,
    '--t-sp': `${reducedMotion() ? 0 : duration}ms`,
    transform: `translate3d(${-(at.value ?? props.index) * PITCH}px, 0, 0)`,
}));
const push = (n: number) => (n === cur.value ? 0 : n < cur.value ? -EXTRA : EXTRA);

let drag: { id: number; x: number; from: number; lastX: number; lastT: number; v: number; moved: boolean } | null =
    null;
function down(e: PointerEvent) {
    if (e.button > 0 || drag) return;
    drag = {
        id: e.pointerId,
        x: e.clientX,
        from: props.index,
        lastX: e.clientX,
        lastT: e.timeStamp,
        v: 0,
        moved: false,
    };
}
function move(e: PointerEvent) {
    const d = drag;
    if (!d || d.id !== e.pointerId) return;
    const dx = e.clientX - d.x;
    if (!d.moved) {
        if (Math.abs(dx) < 6) return;
        d.moved = true;
        d.x = e.clientX;
        el.value?.setPointerCapture(e.pointerId);
        return;
    }
    const dt = Math.max(1, e.timeStamp - d.lastT);
    d.v = 0.6 * d.v + 0.4 * ((e.clientX - d.lastX) / dt);
    d.lastX = e.clientX;
    d.lastT = e.timeStamp;
    let to = d.from - dx / PITCH;
    // Past the ends it resists
    if (to < lo.value) to = lo.value + (to - lo.value) * 0.3;
    else if (to > hi.value) to = hi.value + (to - hi.value) * 0.3;
    const was = cur.value;
    at.value = to;
    if (cur.value !== was) emit('scrub', cur.value);
}
function up(e: PointerEvent) {
    const d = drag;
    if (!d || d.id !== e.pointerId) return;
    drag = null;
    if (!d.moved) return;
    const still = e.timeStamp - d.lastT > 80;
    const n = clamp(Math.round((at.value ?? d.from) - (still ? 0 : (d.v * 140) / PITCH)));
    at.value = null;
    // The click that ends a drag isn't a tap on a picture
    swallow = true;
    setTimeout(() => (swallow = false), 0);
    emit('pick', n);
}
function cancel(e: PointerEvent) {
    if (!drag || drag.id !== e.pointerId) return;
    drag = null;
    at.value = null;
    emit('scrub', null);
}
/** The arrows past the ends, while they're near enough to show */
const ends = computed(() => {
    const out: { d: 1 | -1; n: number; label: string }[] = [];
    if (props.before && cur.value - lo.value <= REACH) out.push({ d: -1, n: lo.value - 1, label: props.before });
    if (props.after && hi.value - cur.value <= REACH) out.push({ d: 1, n: hi.value + 1, label: props.after });
    return out;
});
let swallow = false;
function tap(n: number) {
    if (!swallow && n !== props.index) emit('pick', n);
}
// Turned away in the middle of a drag (the viewer closing): nothing left half-way
onBeforeUnmount(() => at.value !== null && emit('scrub', null));
</script>

<template>
    <div
        ref="el"
        class="strip no-swipe"
        :class="{ held: at !== null }"
        role="group"
        :aria-label="kt('mvStrip')"
        @pointerdown="down"
        @pointermove="move"
        @pointerup="up"
        @pointercancel="cancel"
    >
        <div class="belt" :style="vars">
            <button
                v-for="n in drawn"
                :key="n"
                type="button"
                class="thumb"
                :class="{ cur: n === cur }"
                :style="{ left: `${n * PITCH}px`, translate: `${push(n)}px 0` }"
                :tabindex="n === cur ? 0 : -1"
                :aria-current="n === cur ? 'true' : undefined"
                :aria-label="items[n]!.title || `${n + 1}`"
                @click="tap(n)"
            >
                <img v-if="items[n]!.poster" :src="items[n]!.poster" alt="" draggable="false" decoding="async" />
                <Icon v-else :name="items[n]!.kind === 'image' ? 'photo' : 'video'" :size="18" />
            </button>
            <button
                v-for="e in ends"
                :key="`end${e.d}`"
                v-tip="e.label"
                type="button"
                class="thumb leave"
                :style="{ left: `${e.n * PITCH}px`, translate: `${push(e.n)}px 0` }"
                :aria-label="e.label"
                @click="!swallow && emit('leave', e.d)"
            >
                <Icon :name="e.d > 0 ? 'chevronRight' : 'chevronLeft'" :size="22" />
            </button>
        </div>
    </div>
</template>

<style scoped>
.strip {
    position: relative;
    height: 60px;
    overflow: hidden;
    touch-action: none;
    cursor: grab;
    -webkit-mask-image: linear-gradient(to right, transparent, #000 12%, #000 88%, transparent);
    mask-image: linear-gradient(to right, transparent, #000 12%, #000 88%, transparent);
}
.strip.held {
    cursor: grabbing;
}
.belt {
    position: absolute;
    left: 50%;
    top: 4px;
    height: 52px;
    transition: transform var(--t-sp) var(--ease-sp);
    will-change: transform;
}
/* Under the finger the strip follows it as it is; the widening and the ring still move */
.held .belt {
    transition: none;
}
/* Every picture is laid out at the shown one's size and cut to a sliver: becoming the shown one opens it */
.thumb {
    position: absolute;
    top: 0;
    width: 52px;
    height: 52px;
    margin-left: -26px;
    padding: 0;
    border: none;
    /* Solid: a busy photo under the strip never mixes with the neighbours, only darkens them */
    background: var(--stage);
    color: var(--on-sv);
    display: grid;
    place-items: center;
    cursor: inherit;
    clip-path: inset(0 10px round 8px);
    transition:
        translate var(--t-sp) var(--ease-sp),
        clip-path var(--t-sp) var(--ease-sp);
}
/* What comes after the last (or before the first): an arrow on a tint, not a picture */
.thumb.leave {
    background: color-mix(in srgb, var(--on-stage) 18%, var(--stage));
    color: var(--on-stage);
}
.thumb.cur {
    clip-path: inset(0 0 round 14px);
}
.thumb::after {
    content: '';
    position: absolute;
    inset: 0;
    border-radius: 14px;
    box-shadow: inset 0 0 0 2px var(--on-stage);
    opacity: 0;
    transition: opacity 0.2s var(--ease);
}
.thumb.cur::after,
.thumb:focus-visible::after {
    opacity: 1;
}
.thumb:focus-visible {
    outline: none;
}
.thumb img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    opacity: 0.8;
    transition: opacity 0.2s var(--ease);
    -webkit-user-drag: none;
}
.thumb:is(.cur, :focus-visible) img {
    opacity: 1;
}
</style>
