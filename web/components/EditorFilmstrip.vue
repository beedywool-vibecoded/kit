<script lang="ts">
// The strips already drawn, for the whole page (a few, the last ones): Trim and Cover each mount
// their own strip, and the editor may be opened again on the same video
const stripCache = new Map<string, HTMLCanvasElement>();
function keep(key: string, c: HTMLCanvasElement) {
    stripCache.delete(key);
    stripCache.set(key, c);
    while (stripCache.size > 4) stripCache.delete(stripCache.keys().next().value!);
}
</script>

<script setup lang="ts">
// A video's filmstrip, like Google Photos' trimmer: frames of the whole video drawn in the browser (a
// second, muted <video> seeks to each one), the part kept between two handles with the times over
// them and the rest dimmed, the playhead where the video is. `trim`: drag a handle to cut (that frame
// shows), tap or drag elsewhere to move the playhead; `cover`: the frame in the box is the album's
// tile, drag it inside the cut. Handles are sliders for the keys too (arrows by 0.1 s, Page keys by a
// second). Each finished move is one undo step.
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useSession } from '../lib/editorSession';
import { cleanCut, clock } from '../lib/editorVideo';
import { clampTo, stripCount, stripTimes, timeAt, xAt } from '../lib/editorScrub';
import { kt } from '../lib/kitText';

const props = defineProps<{ mode: 'trim' | 'cover'; video: HTMLVideoElement | null; now: number }>();
const s = useSession();
const strip = ref<HTMLElement>();
const cv = ref<HTMLCanvasElement>();
const width = ref(0);
/** The strip's height (CSS pixels) */
const H = 56;

// ---- Frames ----
// Drawn one by one as the probe reaches them (the strip fills in from the left while the editor is
// already in use), and kept (the last four strips): Trim, Cover and the editor opened again reuse them.
let run = 0;
async function extract() {
    const v = props.video;
    const c = cv.value;
    const w = width.value;
    if (!v?.currentSrc || !c || w < 8 || !v.videoWidth) return;
    const mine = ++run;
    const n = stripCount(w, H, v.videoWidth / v.videoHeight);
    const times = stripTimes(s.video.duration, n);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    c.width = Math.round(w * dpr);
    c.height = Math.round(H * dpr);
    const g = c.getContext('2d')!;
    const key = `${v.currentSrc}|${c.width}x${c.height}|${n}`;
    const kept = stripCache.get(key);
    if (kept) {
        g.drawImage(kept, 0, 0);
        return;
    }
    const probe = document.createElement('video');
    probe.muted = true;
    probe.playsInline = true;
    probe.preload = 'auto';
    probe.src = v.currentSrc;
    try {
        await new Promise<void>((ok, ko) => {
            probe.onloadeddata = () => ok();
            probe.onerror = () => ko(new Error('frames'));
        });
        const slot = c.width / n;
        // Each frame fills its slot, cut to the slot's shape around its middle
        const vw = probe.videoWidth;
        const vh = probe.videoHeight;
        const sw = Math.min(vw, vh * (slot / c.height));
        for (let i = 0; i < n; i++) {
            if (mine !== run) return;
            probe.currentTime = times[i]!;
            await new Promise((ok) => probe.addEventListener('seeked', ok, { once: true }));
            if (mine !== run) return;
            g.drawImage(probe, (vw - sw) / 2, 0, sw, vh, Math.floor(i * slot), 0, Math.ceil(slot), c.height);
        }
        const copy = document.createElement('canvas');
        copy.width = c.width;
        copy.height = c.height;
        copy.getContext('2d')!.drawImage(c, 0, 0);
        keep(key, copy);
    } catch {
        // No frames: the strip stays a plain bar, the handles still work
    } finally {
        probe.removeAttribute('src');
        probe.load();
    }
}
let ro: ResizeObserver | null = null;
let resizeTimer = 0;
onMounted(() => {
    ro = new ResizeObserver(([e]) => {
        const w = Math.round(e!.contentRect.width);
        if (w === width.value) return;
        width.value = w;
        clearTimeout(resizeTimer);
        resizeTimer = window.setTimeout(() => void extract(), 150);
    });
    if (strip.value) ro.observe(strip.value);
});
onBeforeUnmount(() => {
    run++;
    ro?.disconnect();
    clearTimeout(resizeTimer);
});
watch(
    () => props.video?.currentSrc,
    () => void extract()
);

// ---- Positions ----
const d = computed(() => Math.max(0.001, s.video.duration));
const x = (t: number) => xAt(t, width.value, d.value);
const cover = computed(() => s.video.cover ?? s.video.start);
const slotW = computed(() => {
    const v = props.video;
    if (!v?.videoWidth) return H;
    return width.value / stripCount(width.value, H, v.videoWidth / v.videoHeight);
});
/** The times over the handles, kept apart when the handles are close */
const labels = computed(() => {
    const a = x(s.video.start);
    const b = x(s.video.end);
    const gap = 72;
    let la = a;
    let lb = b;
    if (lb - la < gap) {
        const mid = (a + b) / 2;
        la = mid - gap / 2;
        lb = mid + gap / 2;
    }
    const half = 30;
    return {
        a: clampTo(la, half, Math.max(half, width.value - half - gap)),
        b: clampTo(lb, half + gap, Math.max(half + gap, width.value - half)),
    };
});

// ---- Moving ----
function seek(t: number) {
    const v = props.video;
    if (!v) return;
    v.pause();
    v.currentTime = t;
}
function setCut(start: number, end: number, moved: 'start' | 'end') {
    const c = cleanCut({ ...s.video, start, end });
    Object.assign(s.video, { start: c.start, end: c.end, cover: c.cover });
    seek(moved === 'start' ? c.start : c.end);
}
function setCover(t: number) {
    s.video.cover = Math.round(clampTo(t, s.video.start, s.video.end) * 1000) / 1000;
    seek(s.video.cover);
}
type Grab = 'start' | 'end' | 'cover' | 'seek';
let grab: Grab | null = null;
let grabOffset = 0;
const held = ref<Grab | null>(null);
const at = (e: PointerEvent) => timeAt(e.clientX - strip.value!.getBoundingClientRect().left, width.value, d.value);
function down(e: PointerEvent) {
    if (e.button > 0 || !strip.value) return;
    strip.value.setPointerCapture(e.pointerId);
    const target = (e.target as HTMLElement).closest<HTMLElement>('[data-grab]')?.dataset.grab as Grab | undefined;
    const t = at(e);
    grab = target ?? (props.mode === 'cover' ? 'cover' : 'seek');
    // A handle keeps where it was taken (no jump under the finger)
    grabOffset = grab === 'start' ? s.video.start - t : grab === 'end' ? s.video.end - t : 0;
    if (grab === 'cover' && target) grabOffset = cover.value - t;
    held.value = grab;
    drag(t);
}
function drag(t: number) {
    const v = t + grabOffset;
    if (grab === 'start') setCut(v, s.video.end, 'start');
    else if (grab === 'end') setCut(s.video.start, v, 'end');
    else if (grab === 'cover') setCover(v);
    else if (grab === 'seek') seek(clampTo(v, s.video.start, s.video.end));
}
function move(e: PointerEvent) {
    if (grab) drag(at(e));
}
function up() {
    if (grab && grab !== 'seek') s.commit();
    grab = null;
    held.value = null;
}
function key(e: KeyboardEvent, which: 'start' | 'end' | 'cover') {
    const by: Record<string, number> = {
        ArrowLeft: -0.1,
        ArrowDown: -0.1,
        ArrowRight: 0.1,
        ArrowUp: 0.1,
        PageDown: -1,
        PageUp: 1,
    };
    if (!(e.key in by)) return;
    e.preventDefault();
    const step = by[e.key]!;
    if (which === 'start') setCut(s.video.start + step, s.video.end, 'start');
    else if (which === 'end') setCut(s.video.start, s.video.end + step, 'end');
    else setCover(cover.value + step);
    s.commit();
}
</script>

<template>
    <div class="film" :class="mode">
        <div class="times" aria-hidden="true">
            <template v-if="mode === 'trim'">
                <span class="time" :style="{ left: `${labels.a}px` }">{{ clock(s.video.start) }}</span>
                <span class="time" :style="{ left: `${labels.b}px` }">{{ clock(s.video.end) }}</span>
            </template>
            <span v-else class="time" :style="{ left: `${clampTo(x(cover), 30, Math.max(30, width - 30))}px` }">{{
                clock(cover)
            }}</span>
        </div>
        <div
            ref="strip"
            class="strip"
            :class="{ held: !!held }"
            @pointerdown="down"
            @pointermove="move"
            @pointerup="up"
            @pointercancel="up"
        >
            <canvas ref="cv" class="frames" aria-hidden="true" />
            <span class="dim l" :style="{ width: `${x(s.video.start)}px` }" />
            <span class="dim r" :style="{ left: `${x(s.video.end)}px` }" />
            <template v-if="mode === 'trim'">
                <span
                    class="window"
                    :style="{ left: `${x(s.video.start)}px`, width: `${x(s.video.end) - x(s.video.start)}px` }"
                />
                <span
                    class="play-head"
                    :class="{ hide: held === 'start' || held === 'end' }"
                    :style="{ left: `${x(clampTo(now, s.video.start, s.video.end))}px` }"
                    aria-hidden="true"
                />
                <span
                    class="handle start"
                    data-grab="start"
                    role="slider"
                    tabindex="0"
                    :aria-label="kt('edStart')"
                    :aria-valuemin="0"
                    :aria-valuemax="s.video.duration"
                    :aria-valuenow="s.video.start"
                    :aria-valuetext="clock(s.video.start)"
                    :style="{ left: `${x(s.video.start)}px` }"
                    @keydown="key($event, 'start')"
                    ><span class="grip"
                /></span>
                <span
                    class="handle end"
                    data-grab="end"
                    role="slider"
                    tabindex="0"
                    :aria-label="kt('edEnd')"
                    :aria-valuemin="0"
                    :aria-valuemax="s.video.duration"
                    :aria-valuenow="s.video.end"
                    :aria-valuetext="clock(s.video.end)"
                    :style="{ left: `${x(s.video.end)}px` }"
                    @keydown="key($event, 'end')"
                    ><span class="grip"
                /></span>
            </template>
            <span
                v-else
                class="cover-box"
                data-grab="cover"
                role="slider"
                tabindex="0"
                :aria-label="kt('edCoverFrame')"
                :aria-valuemin="s.video.start"
                :aria-valuemax="s.video.end"
                :aria-valuenow="cover"
                :aria-valuetext="clock(cover)"
                :style="{
                    left: `${clampTo(x(cover) - slotW / 2, 0, Math.max(0, width - slotW))}px`,
                    width: `${slotW}px`,
                }"
                @keydown="key($event, 'cover')"
            />
        </div>
    </div>
</template>

<style scoped>
.film {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
    /* room for the handles, which stand out of the strip */
    padding: 0 14px;
}
.times {
    position: relative;
    height: 20px;
}
.time {
    position: absolute;
    top: 0;
    translate: -50% 0;
    color: var(--on-surface);
    font-size: 12px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
}
.strip {
    position: relative;
    height: 56px;
    border-radius: 12px;
    background: var(--sch);
    touch-action: none;
    cursor: pointer;
    user-select: none;
    -webkit-user-select: none;
}
.frames {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    border-radius: 12px;
}
.dim {
    position: absolute;
    top: 0;
    bottom: 0;
    background: color-mix(in srgb, var(--stage) 62%, transparent);
    pointer-events: none;
}
.dim.l {
    left: 0;
    border-radius: 12px 0 0 12px;
}
.dim.r {
    right: 0;
    border-radius: 0 12px 12px 0;
}
.window {
    position: absolute;
    top: -3px;
    bottom: -3px;
    border: 3px solid var(--primary);
    border-left-width: 0;
    border-right-width: 0;
    pointer-events: none;
}
/* The handles: 14 px tabs outside the window, 44 px to aim at */
.handle {
    position: absolute;
    top: -3px;
    bottom: -3px;
    width: 14px;
    display: grid;
    place-items: center;
    background: var(--primary);
    cursor: ew-resize;
    outline: none;
    touch-action: none;
}
.handle::before {
    content: '';
    position: absolute;
    inset: 0 -15px;
}
.handle.start {
    translate: -100% 0;
    border-radius: 10px 0 0 10px;
}
.handle.end {
    border-radius: 0 10px 10px 0;
}
.handle:focus-visible {
    box-shadow: 0 0 0 3px var(--on-surface);
}
.grip {
    width: 3px;
    height: 18px;
    border-radius: 2px;
    background: var(--on-primary);
}
.play-head {
    position: absolute;
    top: -6px;
    bottom: -6px;
    width: 3px;
    translate: -50% 0;
    border-radius: 2px;
    background: var(--on-stage);
    box-shadow: 0 0 3px color-mix(in srgb, var(--stage) 70%, transparent);
    pointer-events: none;
    transition: opacity 0.15s var(--ease);
}
.play-head.hide {
    opacity: 0;
}
.cover-box {
    position: absolute;
    top: -4px;
    bottom: -4px;
    border: 3px solid var(--primary);
    border-radius: 10px;
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--stage) 50%, transparent);
    cursor: grab;
    outline: none;
}
.cover-box:focus-visible {
    box-shadow: 0 0 0 3px var(--on-surface);
}
</style>
