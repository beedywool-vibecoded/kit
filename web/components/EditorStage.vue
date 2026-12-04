<script setup lang="ts">
// The editor's picture: the photo or the video's frame drawn on a canvas with the edit applied
// (lib/editorRender.ts), and over it what takes the pointer. Ported from Stash's picture editor:
// one box per element (a tap chooses, a drag moves, the corner handle resizes, the top handle turns,
// two fingers on the chosen one resize and turn it); on the empty picture a drag pans, two fingers or
// the wheel zoom (photos). The pen and the blur brush paint a stroke instead. The crop tool shows the
// whole frame with the crop's frame and handles over it (drag a corner, an edge, or inside to move).
// Each finished change is one undo step (session.commit).
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, toRaw, watch } from 'vue';
import Icon from './Icon.vue';
import { useSession } from '../lib/editorSession';
import {
    clamp,
    cropOf,
    dragCrop,
    frameSize,
    multiply,
    RATIOS,
    ratioValue,
    type Geometry,
    previewScale,
    type Handle,
    type Mat,
    type Rect,
} from '../lib/editorGeometry';
import {
    angleTo,
    bounds,
    brushFrom,
    clampView,
    fitView,
    keepsRatio,
    nextId,
    penFrom,
    pinch,
    resizeTo,
    scaled,
    thin,
    update,
    without,
    zoomAt,
    type El,
    type Pt,
} from '../lib/editorModel';
import { drawElements, drawPicture, fitCaption } from '../lib/editorRender';
import { PictureGl } from '../lib/editorGl';
import { between, css, matOf, poseFromStyle, poseOf, screenMatrix, STILL, type Pose } from '../lib/editorMotion';
import { reducedMotion, spring, springAt } from '../lib/motion';
import { kt } from '../lib/kitText';

/**
 * `covered`: how much of the stage's right and bottom edges the controls lie over (their sheet's
 * rounded corners, the side card). The stage runs on under them, so a picture zoomed or panned there
 * goes on under the controls and their corners show it, never a band of another colour; the picture is
 * fitted and centred in what's left.
 */
const props = defineProps<{ busy?: boolean; covered?: { right: number; bottom: number } }>();
const s = useSession();
const stage = ref<HTMLElement>();
const cv = ref<HTMLCanvasElement>();
/** the picture's box (its canvases clipped to it) and what sits over it */
const picBox = ref<HTMLElement>();
const overlay = ref<HTMLElement>();

const cropping = computed(() => s.tool === 'crop');
/** What shows: the whole frame while cropping, else the crop */
const viewGeometry = computed<Geometry>(() =>
    cropping.value ? { ...s.state.geometry, crop: null } : s.state.geometry
);
const viewRect = computed(() => cropOf(s.src, viewGeometry.value));
const pic = computed(() => ({ w: viewRect.value.w, h: viewRect.value.h }));
const frame = computed(() => frameSize(s.src, s.state.geometry.rot90));

// ---- View: zoom and pan (in frame pixels of the shown part) ----
const view = reactive({ k: 1, ox: 0, oy: 0 });
const stageSize = reactive({ w: 1, h: 1 });
const fitted = ref(true);
// The same small margin around the picture whatever the tool (room for the crop's handles): the
// picture gets all the space the controls leave, and re-fits as their sheet glides to a new height
const MARGIN = 16;
const fitK = computed(() => fitView(pic.value, stageSize, MARGIN).k);
function fit() {
    Object.assign(view, fitView(pic.value, stageSize, MARGIN));
    fitted.value = true;
}
function zoomBy(f: number, at?: Pt) {
    if (s.kind === 'video') return;
    const k = clamp(view.k * f, fitK.value, Math.max(fitK.value * 8, 4));
    Object.assign(
        view,
        clampView(zoomAt(view, at ?? { x: stageSize.w / 2, y: stageSize.h / 2 }, k), pic.value, stageSize)
    );
    fitted.value = Math.abs(k - fitK.value) < 1e-6;
    if (fitted.value) fit();
}
// `stageSize` is the part of the stage the controls leave (fitting, centring, panning limits)
const box = { w: 1, h: 1 };
function measure() {
    stageSize.w = Math.max(1, box.w - (props.covered?.right ?? 0));
    stageSize.h = Math.max(1, box.h - (props.covered?.bottom ?? 0));
    if (fitted.value) fit();
    else Object.assign(view, clampView(view, pic.value, stageSize));
}
let ro: ResizeObserver | null = null;
onMounted(() => {
    ro = new ResizeObserver(([e]) => {
        box.w = e!.contentRect.width;
        box.h = e!.contentRect.height;
        measure();
    });
    if (stage.value) ro.observe(stage.value);
});
onBeforeUnmount(() => ro?.disconnect());
watch(() => [props.covered?.right, props.covered?.bottom], measure);
// A new shape (a turn, the crop tool opening or closing): fitted again
watch(
    () => [pic.value.w, pic.value.h, cropping.value],
    () => fit()
);

/** A stage point (CSS pixels) in frame pixels */
const toFrame = (p: Pt): Pt => ({
    x: (p.x - view.ox) / view.k + viewRect.value.x,
    y: (p.y - view.oy) / view.k + viewRect.value.y,
});
/** The middle of what shows, in frame pixels: new elements go there */
function centre(): Pt {
    const c = toFrame({ x: stageSize.w / 2, y: stageSize.h / 2 });
    const r = viewRect.value;
    return { x: clamp(c.x, r.x, r.x + r.w), y: clamp(c.y, r.y, r.y + r.h) };
}
/** Stage pixels per frame pixel now (the arrows nudge the chosen element by screen pixels) */
const zoom = () => view.k;
defineExpose({ centre, fit, zoomBy, zoom });

// ---- Drawing ----
// Two layers, each redrawn only when what it shows changes, at most once a frame:
// - the picture (`cv`): the working copy or the video's frame with the geometry and the colours, on the
//   GPU (lib/editorGl.ts, one draw call), or with the canvas on the CPU where WebGL2 is missing;
// - the marks (`marks`, photos): the elements over it, so moving a sticker or drawing a line never
//   colours the photo again. A blur or a pixelation reads what is under it: then the marks' layer
//   starts from a copy of the picture.
// Both canvases are as large as the fitted picture on screen × the device pixel ratio (`P`), never the
// photo's own size.
const dpr = () => (typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1);
const marks = ref<HTMLCanvasElement>();
const P = computed(() => {
    const p = previewScale(fitK.value, dpr(), pic.value);
    // The canvas way works on every pixel: smaller, as before (a video's every frame)
    return gpu.value ? p : Math.min(p, (s.kind === 'video' ? 960 : 1600) / Math.max(pic.value.w, pic.value.h));
});
const canvasSize = computed(() => ({
    w: Math.max(1, Math.round(pic.value.w * P.value)),
    h: Math.max(1, Math.round(pic.value.h * P.value)),
}));
let gl: PictureGl | null = null;
const gpu = ref(true);
let glSource: CanvasImageSource | null = null;
/** the video moved to another frame since it was last sent to the GPU */
let videoFresh = false;
let picDirty = true;
let marksDirty = true;
let frameReq = 0;
const hasEffects = (els: readonly El[]) =>
    els.some((e) => e.kind === 'blur' || e.kind === 'pixelate' || e.kind === 'brush');

function ensureGl(c: HTMLCanvasElement) {
    if (gl || !gpu.value) return;
    gl = PictureGl.create(c, () => {
        // The GPU let go (a phone under pressure): the canvas way from now on, on a new canvas
        gl = null;
        gpu.value = false;
        glSource = null;
        canvasKey.value++;
    });
    if (!gl) {
        // This canvas may hold a WebGL context that failed to set up: the canvas way on a new one
        gpu.value = false;
        canvasKey.value++;
    }
}
/** Bumped to swap the picture's canvas for a new one (a canvas keeps the first kind of context it gave) */
const canvasKey = ref(0);

function drawPictureLayer() {
    const c = cv.value;
    const src = s.source;
    if (!c || !src) return;
    const { w, h } = canvasSize.value;
    if (c.width !== w || c.height !== h) {
        c.width = w;
        c.height = h;
    }
    ensureGl(c);
    if (gl) {
        // A photo goes to the GPU once; a video each time it shows a new frame
        if (glSource !== src || videoFresh) {
            gl.upload(src as TexImageSource);
            glSource = src;
            videoFresh = false;
        }
        gl.render(s.src, viewGeometry.value, s.state.look, P.value);
        return;
    }
    const g = c.getContext('2d', { willReadFrequently: true });
    if (!g) return;
    drawPicture(g, src, s.src, viewGeometry.value, s.state.look, P.value);
}
function drawMarksLayer() {
    const m = marks.value;
    if (!m) return;
    const { w, h } = canvasSize.value;
    if (m.width !== w || m.height !== h) {
        m.width = w;
        m.height = h;
    }
    const g = m.getContext('2d')!;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, w, h);
    // Plain objects: the pen's many points read without Vue's proxies
    const els = toRaw(s.state.els).map((e) => toRaw(e));
    if (!els.length) return;
    if (hasEffects(els) && cv.value) g.drawImage(cv.value, 0, 0, w, h);
    drawElements(g, els, P.value, { x: viewRect.value.x, y: viewRect.value.y });
}
function drawFrame() {
    frameReq = 0;
    if (picDirty) {
        picDirty = false;
        drawPictureLayer();
        // the marks copy the picture under their effects
        if (s.kind === 'image' && hasEffects(s.state.els)) marksDirty = true;
    }
    if (marksDirty && s.kind === 'image') {
        marksDirty = false;
        drawMarksLayer();
    }
}
function paint(layer: 'picture' | 'marks' | 'both' = 'both') {
    if (layer !== 'marks') picDirty = true;
    if (layer !== 'picture') marksDirty = true;
    if (!frameReq) frameReq = requestAnimationFrame(drawFrame);
}
// What each layer shows, compared by reference: every change to the edit replaces the object it
// changes (never a deep watch over the elements and their points)
watch(
    () => [s.source, viewGeometry.value, s.state.look, canvasSize.value.w, canvasSize.value.h, canvasKey.value],
    () => paint('both')
);
watch(
    () => [s.state.els, viewRect.value.x, viewRect.value.y],
    () => paint('marks')
);
onBeforeUnmount(() => {
    cancelAnimationFrame(frameReq);
    gl?.dispose();
    gl = null;
});
// A caption's box follows its text (more lines, a larger size)
watch(
    () => s.state.els,
    (l) => {
        for (const e of l) {
            if (e.kind !== 'caption') continue;
            const h = fitCaption(e);
            if (Math.abs(h - e.h) > 0.5) s.state.els = update(s.state.els, e.id, { h });
        }
    },
    { immediate: true }
);
// A video: each new frame goes to the canvas as it comes (requestVideoFrameCallback), and after a seek
let vfc = 0;
function onFrame() {
    picDirty = true;
    videoFresh = true;
    // Drawn now, in the video's own frame callback: no waiting for the next animation frame
    if (frameReq) cancelAnimationFrame(frameReq);
    drawFrame();
}
function watchVideo(v: HTMLVideoElement) {
    const tick = () => {
        onFrame();
        vfc =
            'requestVideoFrameCallback' in v
                ? v.requestVideoFrameCallback(tick)
                : (requestAnimationFrame(tick) as unknown as number);
    };
    tick();
    v.addEventListener('seeked', onFrame);
}
function unwatchVideo(v: HTMLVideoElement) {
    v.removeEventListener('seeked', onFrame);
    if ('cancelVideoFrameCallback' in v) v.cancelVideoFrameCallback(vfc);
    else cancelAnimationFrame(vfc);
}
watch(
    () => s.source,
    (src, was) => {
        if (was instanceof HTMLVideoElement) unwatchVideo(was);
        if (src instanceof HTMLVideoElement) watchVideo(src);
        paint();
    },
    { immediate: true }
);
onBeforeUnmount(() => {
    const v = s.source;
    if (v instanceof HTMLVideoElement) unwatchVideo(v);
});

// ---- Motion ----
// A turn, a flip, straightening by a reset or the keys, undo and redo: the picture is drawn once in its
// new place, then shown where it was (CSS translate, rotate and scale, on the compositor: never a new
// draw per frame) and let go on the slowEffects spring, so it lands exactly where the layout puts it.
// - turns and flips move the picture's box and what sits over it (the crop's frame turns with it);
// - straightening turns the canvases inside the box (clipped to it, like the dial's live preview),
//   through the angles in between with the cover scale of each, sampled as keyframes;
// - a dial being dragged stays live: no motion, and one still settling stops where it is.
// A change in the middle of a motion starts from where the picture shows, never from a jump.
let moving: Animation[] = [];
const outerEls = () => [picBox.value, overlay.value].filter((e): e is HTMLElement => !!e);
const innerEls = () => [cv.value, marks.value].filter((e): e is HTMLCanvasElement => !!e);
const shownOf = (g: Geometry): Geometry => (cropping.value ? { ...g, crop: null } : g);
const poseNow = (el: HTMLElement | undefined): Pose => (el ? poseFromStyle(getComputedStyle(el)) : STILL);
function stopMotion(els: HTMLElement[]) {
    moving = moving.filter((a) => {
        const target = (a.effect as KeyframeEffect | null)?.target;
        if (!target || !els.includes(target as HTMLElement)) return true;
        a.cancel();
        return false;
    });
}
function play(el: HTMLElement, frames: Keyframe[], linear: boolean) {
    const { easing, duration } = spring('slowEffects');
    el.style.willChange = 'translate, rotate, scale';
    const a = el.animate(frames, { duration, easing: linear ? 'linear' : easing, fill: 'none' });
    moving.push(a);
    const done = () => {
        moving = moving.filter((x) => x !== a);
        if (!moving.some((x) => (x.effect as KeyframeEffect | null)?.target === el)) el.style.willChange = '';
    };
    a.onfinish = done;
    a.oncancel = done;
}
/** The view and pose before a change, kept until the new layout is there */
let before: { m: Mat; pivot: Pt; outer: Mat; inner: Mat; turned: boolean } | null = null;
watch(
    () => s.state.geometry,
    (next, was) => {
        if (!was || !s.source || !picBox.value) return;
        const turned = next.rot90 !== was.rot90 || next.flipH !== was.flipH || next.flipV !== was.flipV;
        if (!turned && next.angle === was.angle) return;
        if (!turned && s.scrubbing) {
            // Dragged: the picture follows the finger; a settle still going stops where it is
            if (moving.length) stopMotion(innerEls());
            return;
        }
        if (reducedMotion()) return;
        if (before) {
            // Two changes before the layout caught up: the first one's start stands
            before.turned ||= turned;
            return;
        }
        // Read now, while the layout still shows the old picture
        const old = cropOf(s.src, shownOf(was));
        const pivot = { x: view.ox + (old.w * view.k) / 2, y: view.oy + (old.h * view.k) / 2 };
        before = {
            m: screenMatrix(s.src, shownOf(was), view),
            pivot,
            outer: matOf(poseNow(picBox.value), pivot),
            inner: matOf(poseNow(cv.value), pivot),
            turned,
        };
        void nextTick(startMotion);
    },
    { flush: 'sync' }
);
function startMotion() {
    const b = before;
    before = null;
    if (!b || !picBox.value) return;
    const g = viewGeometry.value;
    const m = screenMatrix(s.src, g, view);
    const pivot = { x: view.ox + (pic.value.w * view.k) / 2, y: view.oy + (pic.value.h * view.k) / 2 };
    // The new picture drawn now, so it shows on the same frame as the motion's first step
    if (frameReq) cancelAnimationFrame(frameReq);
    picDirty = true;
    marksDirty = true;
    drawFrame();
    const back = between(b.m, m);
    if (b.turned) {
        // Where it shows now (a motion going on included), then its way home
        const from = poseOf(multiply(b.outer, multiply(b.inner, back)), pivot);
        stopMotion([...outerEls(), ...innerEls()]);
        for (const el of outerEls()) play(el, [css(from), css(STILL)], false);
        return;
    }
    // Straightening: through the angles in between, each covering the frame like the static picture
    const from = poseOf(multiply(b.inner, back), pivot);
    const a1 = g.angle;
    const a0 = a1 + from.rot;
    const steps = 16;
    const { duration } = spring('slowEffects');
    const frames: Keyframe[] = [];
    for (let i = 0; i <= steps; i++) {
        const e = i === steps ? 1 : springAt('slowEffects', (duration * i) / steps);
        const gi = { ...g, angle: a0 + (a1 - a0) * e };
        frames.push({
            ...css(i === steps ? STILL : poseOf(between(screenMatrix(s.src, gi, view), m), pivot)),
            offset: i / steps,
        });
    }
    stopMotion(innerEls());
    for (const el of innerEls()) play(el, frames, true);
    // The elements' boxes follow the picture (Markup); the crop's frame doesn't turn with straightening
    if (
        !cropping.value &&
        overlay.value &&
        !moving.some((a) => (a.effect as KeyframeEffect | null)?.target === overlay.value)
    )
        play(overlay.value, frames, true);
}
onBeforeUnmount(() => moving.forEach((a) => a.cancel()));

// ---- Pointer ----
type Gesture =
    | { t: 'move'; id: number; from: Pt; orig: El; moved: boolean }
    | { t: 'resize'; id: number; orig: El }
    | { t: 'rotate'; id: number; orig: El }
    | { t: 'pan'; from: Pt; ox: number; oy: number; moved: boolean }
    | { t: 'pinchEl'; id: number; a: Pt; b: Pt; orig: El }
    | { t: 'pinchView'; a: Pt; b: Pt; view: { k: number; ox: number; oy: number } }
    | { t: 'paint'; id: number; pts: Pt[] }
    | { t: 'crop'; handle: Handle; from: Pt; orig: Rect };
const pointers = new Map<number, Pt>();
let g: Gesture | null = null;
/** the crop being dragged: its thirds show */
const cropDrag = ref(false);
/** an element being moved, resized or turned: its floating bar steps aside */
const elDrag = ref(false);
const hover = ref<Pt | null>(null);

const set = (id: number, patch: Partial<El>) => (s.state.els = update(s.state.els, id, patch));
function stagePt(e: PointerEvent | WheelEvent | MouseEvent): Pt {
    const r = stage.value!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
}
function two(): [Pt, Pt] {
    const [a, b] = [...pointers.values()];
    return [a!, b!];
}
const penSize = computed(() => Math.max(1, Math.round(Math.min(s.src.w, s.src.h) * s.prefs.penShare)));
const markerSize = computed(() => Math.max(2, Math.round(Math.min(s.src.w, s.src.h) * s.prefs.markerShare)));
const brushSize = computed(() => Math.max(2, Math.round(Math.min(s.src.w, s.src.h) * s.prefs.brushShare)));
const brushStrength = computed(() => Math.max(1, Math.round(Math.min(s.src.w, s.src.h) * s.prefs.blurShare)));
function stroke(id: number, pts: Pt[]): El {
    if (s.painting === 'pen') return penFrom(id, pts, penSize.value, s.prefs.penColor);
    if (s.painting === 'marker') return penFrom(id, pts, markerSize.value, s.prefs.markerColor, true);
    return brushFrom(id, pts, brushSize.value, brushStrength.value);
}
const paintSize = () =>
    s.painting === 'pen' ? penSize.value : s.painting === 'marker' ? markerSize.value : brushSize.value;
const strokeGap = () => Math.max(1, paintSize() / 4);

function down(e: PointerEvent) {
    if (!s.source || props.busy || e.button > 0) return;
    stage.value!.setPointerCapture(e.pointerId);
    const p = stagePt(e);
    pointers.set(e.pointerId, p);
    if (pointers.size === 2) {
        // A second finger: a stroke being drawn is dropped; the chosen element (or the view) follows both
        if (g?.t === 'paint') s.state.els = without(s.state.els, g.id);
        if (g?.t === 'crop') return;
        const [a, b] = two();
        const sel = s.selected;
        g =
            sel && g && g.t !== 'pan' && g.t !== 'paint'
                ? { t: 'pinchEl', id: sel.id, a, b, orig: { ...sel } }
                : { t: 'pinchView', a, b, view: { ...view } };
        return;
    }
    if (pointers.size > 2) return;
    const target = e.target as HTMLElement;
    const cropHandle = target.closest<HTMLElement>('[data-crop]')?.dataset.crop as Handle | undefined;
    if (cropping.value) {
        if (cropHandle) {
            g = { t: 'crop', handle: cropHandle, from: p, orig: cropOf(s.src, s.state.geometry) };
            cropDrag.value = true;
            return;
        }
        g = { t: 'pan', from: p, ox: view.ox, oy: view.oy, moved: false };
        return;
    }
    const handle = target.closest<HTMLElement>('[data-handle]')?.dataset.handle;
    const boxId = Number(target.closest<HTMLElement>('[data-id]')?.dataset.id ?? NaN);
    const sel = s.selected;
    if (handle && sel) {
        g =
            handle === 'rotate'
                ? { t: 'rotate', id: sel.id, orig: { ...sel } }
                : { t: 'resize', id: sel.id, orig: { ...sel } };
        return;
    }
    if (s.painting) {
        const id = nextId(s.state.els);
        const at = toFrame(p);
        g = { t: 'paint', id, pts: [at] };
        s.state.els = [...s.state.els, stroke(id, [at])];
        return;
    }
    if (!Number.isNaN(boxId)) {
        const el = s.state.els.find((x) => x.id === boxId);
        if (el) {
            s.selectedId = el.id;
            g = { t: 'move', id: el.id, from: toFrame(p), orig: { ...el }, moved: false };
            return;
        }
    }
    g = { t: 'pan', from: p, ox: view.ox, oy: view.oy, moved: false };
}
function move(e: PointerEvent) {
    const p = stagePt(e);
    if (e.pointerType === 'mouse') hover.value = p;
    if (!pointers.has(e.pointerId) || !g) return;
    pointers.set(e.pointerId, p);
    const cur = g;
    switch (cur.t) {
        case 'crop': {
            const ratioChoice = RATIOS.find((r) => r.id === s.ratioId) ?? RATIOS[0]!;
            const next = dragCrop(
                cur.orig,
                cur.handle,
                (p.x - cur.from.x) / view.k,
                (p.y - cur.from.y) / view.k,
                frame.value,
                ratioValue(ratioChoice, frame.value),
                Math.max(16, Math.min(frame.value.w, frame.value.h) * 0.05)
            );
            s.state.geometry = { ...s.state.geometry, crop: next };
            return;
        }
        case 'move': {
            const q = toFrame(p);
            const dx = q.x - cur.from.x;
            const dy = q.y - cur.from.y;
            if (!cur.moved && Math.hypot(dx * view.k, dy * view.k) < 4) return;
            cur.moved = true;
            elDrag.value = true;
            const r = viewRect.value;
            // Its centre stays on the picture (what is off it isn't saved)
            set(cur.id, { x: clamp(cur.orig.x + dx, r.x, r.x + r.w), y: clamp(cur.orig.y + dy, r.y, r.y + r.h) });
            return;
        }
        case 'resize': {
            elDrag.value = true;
            const o = cur.orig;
            const r = resizeTo(o, toFrame(p), keepsRatio(o.kind) || e.shiftKey);
            const next = keepsRatio(o.kind)
                ? scaled(o, r.scale)
                : o.kind === 'brush' || o.kind === 'pen'
                  ? { ...o, w: r.w, h: r.h, radius: Math.max(1, o.radius * Math.sqrt(r.scale)) }
                  : { ...o, w: r.w, h: r.h };
            // A caption's handle widens its box (the text wraps again) and grows its letters
            set(cur.id, next.kind === 'caption' ? { w: next.w, size: next.size } : next);
            return;
        }
        case 'rotate':
            elDrag.value = true;
            set(cur.id, { rot: angleTo(cur.orig, toFrame(p)) });
            return;
        case 'pan': {
            const dx = p.x - cur.from.x;
            const dy = p.y - cur.from.y;
            if (!cur.moved && Math.hypot(dx, dy) < 4) return;
            cur.moved = true;
            if (fitted.value) return;
            Object.assign(view, clampView({ k: view.k, ox: cur.ox + dx, oy: cur.oy + dy }, pic.value, stageSize));
            return;
        }
        case 'pinchEl': {
            if (pointers.size < 2) return;
            elDrag.value = true;
            const [a, b] = two();
            const r = pinch(cur.a, cur.b, a, b);
            const sc = scaled(cur.orig, r.scale);
            set(cur.id, {
                ...sc,
                x: cur.orig.x + r.dx / view.k,
                y: cur.orig.y + r.dy / view.k,
                rot: Math.round((cur.orig.rot + r.turn) * 10) / 10,
            });
            return;
        }
        case 'pinchView': {
            if (pointers.size < 2 || s.kind === 'video') return;
            const [a, b] = two();
            const r = pinch(cur.a, cur.b, a, b);
            const k = clamp(cur.view.k * r.scale, fitK.value, Math.max(fitK.value * 8, 4));
            const mid = { x: (cur.a.x + cur.b.x) / 2, y: (cur.a.y + cur.b.y) / 2 };
            const z = zoomAt(cur.view, mid, k);
            Object.assign(view, clampView({ k, ox: z.ox + r.dx, oy: z.oy + r.dy }, pic.value, stageSize));
            fitted.value = false;
            return;
        }
        case 'paint': {
            cur.pts.push(toFrame(p));
            const pts = thin(cur.pts, strokeGap());
            s.state.els = s.state.els.map((x) => (x.id === cur.id ? stroke(cur.id, pts) : x));
            return;
        }
    }
}
function up(e: PointerEvent) {
    if (!pointers.delete(e.pointerId)) return;
    const cur = g;
    if (!pointers.size) {
        cropDrag.value = false;
        elDrag.value = false;
    }
    if (pointers.size > 0) {
        // One finger left of two: carry on from where it is, as a move or a pan
        if (cur?.t === 'pinchEl' || cur?.t === 'pinchView') {
            if (cur.t === 'pinchEl') s.commit();
            const p = [...pointers.values()][0]!;
            const sel = s.selected;
            g =
                cur.t === 'pinchEl' && sel
                    ? { t: 'move', id: sel.id, from: toFrame(p), orig: { ...sel }, moved: true }
                    : { t: 'pan', from: p, ox: view.ox, oy: view.oy, moved: true };
        }
        return;
    }
    g = null;
    if (!cur) return;
    if (cur.t === 'pan') {
        // A tap on the empty picture lets go of the chosen one
        if (!cur.moved) s.selectedId = null;
        return;
    }
    if (cur.t === 'pinchView') return;
    if (cur.t === 'paint') {
        const pts = thin(cur.pts, strokeGap());
        set(cur.id, stroke(cur.id, pts));
    }
    if (cur.t === 'move' && !cur.moved) return;
    s.commit();
}
function cancel(e: PointerEvent) {
    pointers.delete(e.pointerId);
    cropDrag.value = false;
    elDrag.value = false;
    if (g?.t === 'paint') s.state.els = without(s.state.els, g.id);
    else if (g && g.t !== 'pan' && g.t !== 'pinchView') s.commit();
    if (!pointers.size) g = null;
}
function wheel(e: WheelEvent) {
    if (!s.source || s.kind === 'video') return;
    e.preventDefault();
    // A wheel or a trackpad pinch (ctrl) zooms at the pointer; a trackpad's two-finger move pans
    if (e.ctrlKey || e.deltaMode !== 0 || Math.abs(e.deltaY) >= 50)
        zoomBy(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.002)), stagePt(e));
    else if (!fitted.value)
        Object.assign(
            view,
            clampView({ k: view.k, ox: view.ox - e.deltaX, oy: view.oy - e.deltaY }, pic.value, stageSize)
        );
}

// ---- What sits over the canvas ----
const ox = computed(() => viewRect.value.x);
const oy = computed(() => viewRect.value.y);
const boxStyle = (e: El) => ({
    left: `${(e.x - ox.value - e.w / 2) * view.k}px`,
    top: `${(e.y - oy.value - e.h / 2) * view.k}px`,
    width: `${e.w * view.k}px`,
    height: `${e.h * view.k}px`,
    transform: `rotate(${e.rot}deg)`,
});
const picStyle = computed(() => {
    const w = pic.value.w * view.k;
    const h = pic.value.h * view.k;
    return {
        width: `${w}px`,
        height: `${h}px`,
        transform: `translate(${view.ox}px, ${view.oy}px)`,
        // The picture's middle: a turn or a flip happens about it (see Motion)
        transformOrigin: `${view.ox + w / 2}px ${view.oy + h / 2}px`,
    };
});
const cropStyle = computed(() => {
    const c = cropOf(s.src, s.state.geometry);
    return {
        left: `${c.x * view.k}px`,
        top: `${c.y * view.k}px`,
        width: `${c.w * view.k}px`,
        height: `${c.h * view.k}px`,
    };
});
const ring = computed(() => {
    if (!s.painting || !hover.value) return null;
    const d = paintSize() * 2 * view.k;
    return {
        width: `${d}px`,
        height: `${d}px`,
        transform: `translate(${hover.value.x - d / 2}px, ${hover.value.y - d / 2}px)`,
    };
});
const HANDLES: Handle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
const LABEL: Record<El['kind'], () => string> = {
    caption: () => kt('edText'),
    blur: () => kt('edBlur'),
    pixelate: () => kt('edPixelate'),
    bar: () => kt('edBlackBar'),
    shape: () => kt('edShape'),
    sticker: () => kt('edSticker'),
    stamp: () => kt('edStamp'),
    brush: () => kt('edBlurBrush'),
    pen: () => kt('edDrawing'),
};
// The chosen element's floating bar: under it, or over it (past its turn handle) when there's no
// room below; inside the stage
const BAR_W = 5 * 48 + 8;
const BAR_H = 56;
const barAt = computed(() => {
    const e = s.selected;
    if (!e || !showBoxes.value) return null;
    const b = bounds(e);
    const x = (b.x - ox.value) * view.k + view.ox;
    const y = (b.y - oy.value) * view.k + view.oy;
    const w = b.w * view.k;
    const h = b.h * view.k;
    let top = y + h + 20;
    if (top + BAR_H > stageSize.h - 8) top = y - 52 - BAR_H;
    top = clamp(top, 8, Math.max(8, stageSize.h - BAR_H - 8));
    const left = clamp(x + w / 2 - BAR_W / 2, 8, Math.max(8, stageSize.w - BAR_W - 8));
    return { left: `${left}px`, top: `${top}px` };
});
const showBoxes = computed(() => s.kind === 'image' && s.tool === 'markup' && !s.painting);
</script>

<template>
    <div
        ref="stage"
        class="stage"
        :class="{ painting: !!s.painting, cropping }"
        @pointerdown="down"
        @pointermove="move"
        @pointerup="up"
        @pointercancel="cancel"
        @pointerleave="hover = null"
        @wheel="wheel"
    >
        <template v-if="s.source">
            <div ref="picBox" class="pic" :style="picStyle">
                <canvas :key="canvasKey" ref="cv" class="layer" role="img" :aria-label="kt('edPictureAsSaved')" />
                <canvas v-if="s.kind === 'image'" ref="marks" class="layer marks" aria-hidden="true" />
            </div>
            <div ref="overlay" class="overlay" :class="{ inert: !showBoxes }" :style="picStyle">
                <template v-if="showBoxes">
                    <div
                        v-for="e in s.state.els"
                        :key="e.id"
                        class="el"
                        :class="{ sel: e.id === s.selectedId }"
                        :data-id="e.id"
                        :style="boxStyle(e)"
                        :aria-label="LABEL[e.kind]()"
                    >
                        <template v-if="e.id === s.selectedId">
                            <span class="stalk" aria-hidden="true" />
                            <span class="handle rot" data-handle="rotate" aria-hidden="true"
                                ><Icon name="reset" :size="14"
                            /></span>
                            <span class="handle size" data-handle="resize" aria-hidden="true" />
                        </template>
                    </div>
                </template>
                <div
                    v-if="cropping"
                    class="crop"
                    :class="{ dragging: cropDrag }"
                    :style="cropStyle"
                    data-crop="move"
                    :aria-label="kt('edCrop')"
                >
                    <span class="third v1" /><span class="third v2" /><span class="third h1" /><span class="third h2" />
                    <span v-for="h in HANDLES" :key="h" class="ch" :class="h" :data-crop="h" aria-hidden="true" />
                </div>
            </div>
            <span v-if="ring" class="ring" :style="ring" aria-hidden="true" />
            <Transition name="bar">
                <div
                    v-if="barAt && !elDrag && !busy"
                    class="el-bar"
                    :style="barAt"
                    role="toolbar"
                    :aria-label="LABEL[s.selected!.kind]()"
                    @pointerdown.stop
                >
                    <button
                        v-tip="kt('edBringToFront')"
                        type="button"
                        class="ed-ib st"
                        :aria-label="kt('edBringToFront')"
                        :disabled="s.atFront"
                        @click="s.orderSelected('front')"
                    >
                        <Icon name="toFront" />
                    </button>
                    <button
                        v-tip="kt('edSendToBack')"
                        type="button"
                        class="ed-ib st"
                        :aria-label="kt('edSendToBack')"
                        :disabled="s.atBack"
                        @click="s.orderSelected('back')"
                    >
                        <Icon name="toBack" />
                    </button>
                    <button
                        v-tip="kt('edDuplicate')"
                        type="button"
                        class="ed-ib st"
                        :aria-label="kt('edDuplicate')"
                        @click="s.duplicateSelected()"
                    >
                        <Icon name="copy" />
                    </button>
                    <button
                        v-tip="kt('delete')"
                        type="button"
                        class="ed-ib st danger"
                        :aria-label="kt('delete')"
                        @click="s.removeSelected()"
                    >
                        <Icon name="remove" />
                    </button>
                    <button
                        v-tip="kt('edDone')"
                        type="button"
                        class="ed-ib st"
                        :aria-label="kt('edDone')"
                        @click="s.selectedId = null"
                    >
                        <Icon name="check" />
                    </button>
                </div>
            </Transition>
        </template>
        <slot />
    </div>
</template>

<style scoped>
.stage {
    position: relative;
    overflow: hidden;
    background: var(--stage);
    touch-action: none;
    user-select: none;
    -webkit-user-select: none;
    min-height: 0;
}
.stage.painting {
    cursor: crosshair;
}
.pic,
.overlay {
    position: absolute;
    top: 0;
    left: 0;
}
/* The canvases fill the box and are clipped to it: straightening's motion turns them inside */
.pic {
    overflow: hidden;
}
.layer {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
}
.marks {
    pointer-events: none;
}
.overlay.inert {
    pointer-events: none;
}
.overlay.inert .crop {
    pointer-events: auto;
}
.el {
    position: absolute;
    border-radius: 2px;
    cursor: move;
    outline: 1px dashed transparent;
    transition: outline-color 0.2s var(--ease);
}
@media (hover: hover) {
    .el:hover {
        outline-color: color-mix(in srgb, var(--primary) 70%, transparent);
    }
}
.el.sel {
    outline: 2px solid var(--primary);
    outline-offset: 1px;
}
.handle {
    position: absolute;
    display: grid;
    place-items: center;
    width: 22px;
    height: 22px;
    border-radius: 50%;
    background: var(--primary);
    color: var(--on-primary);
    box-shadow: 0 1px 4px color-mix(in srgb, var(--stage) 35%, transparent);
}
/* 40 px to aim at, whatever the drawing */
.handle::before {
    content: '';
    position: absolute;
    inset: -9px;
    border-radius: 50%;
}
.handle.size {
    right: -12px;
    bottom: -12px;
    cursor: nwse-resize;
    background: var(--surface);
    border: 3px solid var(--primary);
}
.handle.rot {
    left: 50%;
    top: -44px;
    translate: -50% 0;
    cursor: grab;
}
.stalk {
    position: absolute;
    left: 50%;
    top: -24px;
    width: 2px;
    height: 22px;
    translate: -50% 0;
    background: var(--primary);
}
.ring {
    position: absolute;
    top: 0;
    left: 0;
    border-radius: 50%;
    border: 2px solid var(--primary);
    box-shadow: 0 0 0 1px color-mix(in srgb, var(--on-stage) 60%, transparent);
    pointer-events: none;
}
/* The crop: outside it dimmed, a thin frame, the thirds while it is dragged, white corner brackets and
   edge bars (each with a 44 px target) */
.crop {
    position: absolute;
    cursor: move;
    outline: 1px solid color-mix(in srgb, var(--on-stage) 80%, transparent);
    box-shadow: 0 0 0 9999px color-mix(in srgb, var(--stage) 62%, transparent);
}
.third {
    position: absolute;
    background: color-mix(in srgb, var(--on-stage) 45%, transparent);
    pointer-events: none;
    opacity: 0;
    transition: opacity 0.2s var(--ease);
}
.crop.dragging .third {
    opacity: 1;
}
.third.v1,
.third.v2 {
    top: 0;
    bottom: 0;
    width: 1px;
}
.third.v1 {
    left: 33.33%;
}
.third.v2 {
    left: 66.66%;
}
.third.h1,
.third.h2 {
    left: 0;
    right: 0;
    height: 1px;
}
.third.h1 {
    top: 33.33%;
}
.third.h2 {
    top: 66.66%;
}
.ch {
    position: absolute;
    width: 22px;
    height: 22px;
    border: 0 solid var(--on-stage);
    filter: drop-shadow(0 0 2px color-mix(in srgb, var(--stage) 60%, transparent));
}
.ch::before {
    content: '';
    position: absolute;
    inset: -11px;
}
.ch.nw {
    left: -4px;
    top: -4px;
    border-width: 4px 0 0 4px;
    border-top-left-radius: 4px;
    cursor: nwse-resize;
}
.ch.ne {
    right: -4px;
    top: -4px;
    border-width: 4px 4px 0 0;
    border-top-right-radius: 4px;
    cursor: nesw-resize;
}
.ch.se {
    right: -4px;
    bottom: -4px;
    border-width: 0 4px 4px 0;
    border-bottom-right-radius: 4px;
    cursor: nwse-resize;
}
.ch.sw {
    left: -4px;
    bottom: -4px;
    border-width: 0 0 4px 4px;
    border-bottom-left-radius: 4px;
    cursor: nesw-resize;
}
.ch.n,
.ch.s {
    left: 50%;
    width: 24px;
    height: 4px;
    translate: -50% 0;
    border-radius: 2px;
    background: var(--on-stage);
    cursor: ns-resize;
}
.ch.n {
    top: -4px;
}
.ch.s {
    bottom: -4px;
}
.ch.e,
.ch.w {
    top: 50%;
    width: 4px;
    height: 24px;
    translate: 0 -50%;
    border-radius: 2px;
    background: var(--on-stage);
    cursor: ew-resize;
}
.ch.e {
    right: -4px;
}
.ch.w {
    left: -4px;
}
/* The chosen element's actions, floating by it */
.el-bar {
    position: absolute;
    z-index: 2;
    display: flex;
    gap: 0;
    padding: 4px;
    border-radius: 28px;
    background: var(--sch);
    color: var(--on-surface);
    box-shadow: 0 4px 16px color-mix(in srgb, var(--stage) 50%, transparent);
}
.el-bar .danger {
    color: var(--error);
}
.bar-enter-active {
    transition:
        opacity 0.2s var(--ease-decel),
        scale 0.24s var(--ease-decel);
}
.bar-leave-active {
    transition: opacity 0.12s var(--ease);
}
.bar-enter-from {
    opacity: 0;
    scale: 0.92;
}
.bar-leave-to {
    opacity: 0;
}
</style>
