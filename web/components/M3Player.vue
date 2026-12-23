<script setup lang="ts">
// The kit's video player (from Stash, also in Frames). The browser's controls are replaced by M3
// Expressive ones: a floating toolbar (seek slider, play, ±10 s, volume, time, speed, quality,
// picture in picture, full screen), a big play button in the middle, the shape loader while the video
// loads or waits for data, a card when it can't play. A new source on the same player keeps the time
// and the play state (a quality change). An audio file plays too: no picture, so the controls stay.
//
// The controls hide 2.5 s into playback without input (the cursor too). With a mouse a click plays
// or pauses and a double click goes full screen; on touch a tap shows or hides the controls and a
// double tap on a side jumps 10 s (again and again while the taps keep coming). Keys (YouTube's)
// work when the player has the focus, or on the whole page with `page-keys`.
//
// What stays in the app, plugged in:
// - `load-source`: a stream the browser can't play (Stash's HLS through hls.js) goes through the
//   app's loader (lib/videoPlayer.ts, SourceLoader), so the kit never depends on hls.js.
// - `sync`: an app sharing playback (Stash's Sync) drives the exposed `video` element itself and tells
//   the player what it means (PlayerSync): following someone, the controls give way to a thin
//   read-only progress line; driving, a held start looks like any loading.
//
// In a viewer: `managed-fullscreen` hands full screen to the parent (`fullscreen` event, the
// `fullscreen` prop says where it is), and `delegate-taps` lets it pass its taps in (`tap()`): the
// viewer holds the pointer for its swipes. The time is painted outside Vue (rAF while playing):
// nothing re-renders each frame.
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import Icon, { type IconName } from './Icon.vue';
import ShapeLoader from './ShapeLoader.vue';
import { animate } from '../lib/motion';
import { kt } from '../lib/kitText';
import {
    SPEEDS,
    bufferedFraction,
    clamp01,
    formatTime,
    fractionAt,
    keyAction,
    levelChoices,
    rangesOf,
    readPrefs,
    savePrefs,
    speedLabel,
    tapSide,
    timeText,
    type KeyAction,
    type LevelChoice,
    type PlayerSource,
    type PlayerSync,
    type SourceHandle,
    type SourceLoader,
} from '../lib/videoPlayer';

export type { PlayerSource, PlayerSync, SourceHandle, SourceLoader };

const props = withDefaults(
    defineProps<{
        source: PlayerSource | null;
        poster?: string;
        autoplay?: boolean;
        loop?: boolean;
        /** Shown when the video fails and the server said nothing better (kitText's by default) */
        errorHint?: string;
        /** The parent does full screen (the viewer): `fullscreen` says where it is */
        managedFullscreen?: boolean;
        fullscreen?: boolean;
        /** The parent holds the pointer and passes its taps in (`tap()`) */
        delegateTaps?: boolean;
        /** The keys work on the whole page (nothing else focused, no dialog open) */
        pageKeys?: boolean;
        /** With `page-keys`: keys from inside these (a CSS selector) are never the player's */
        keysOff?: string;
        label?: string;
        /** The app's loader for what the browser can't play by itself (see SourceLoader) */
        loadSource?: SourceLoader;
        /** The app's playback sharing (see PlayerSync); none: the player is its own */
        sync?: PlayerSync | null;
        /** The toolbar goes in this element, on one line, instead of floating over the picture (the
         *  edge-to-edge viewer's bar): the parent shows and hides it with `chrome` */
        barIn?: HTMLElement | null;
    }>(),
    {
        poster: undefined,
        autoplay: false,
        loop: false,
        errorHint: undefined,
        managedFullscreen: false,
        fullscreen: false,
        delegateTaps: false,
        pageKeys: false,
        keysOff: undefined,
        label: undefined,
        loadSource: undefined,
        sync: null,
        barIn: undefined,
    }
);
const emit = defineEmits<{ fullscreen: []; chrome: [shown: boolean]; size: [w: number, h: number] }>();

const root = ref<HTMLElement>();
const video = ref<HTMLVideoElement>();
const seekEl = ref<HTMLElement>();
const curEl = ref<HTMLElement>();
const bubbleEl = ref<HTMLElement>();
const menuEl = ref<HTMLElement>();

const hint = computed(() => props.errorHint ?? kt('playerErrorHint'));
const syncHolding = computed(() => Boolean(props.sync?.holding));

// ---- What the video is doing (changes only on its events) ----

const paused = ref(true);
const ended = ref(false);
const duration = ref(NaN);
const volume = ref(1);
const muted = ref(false);
const rate = ref(1);
const ready = ref(0);
const seeking = ref(false);
const error = ref<string | null>(null);
/** Play was asked for before the video could (autoplay, a tap): the poster waits with the loader */
const wants = ref(false);
const pip = ref(false);
const ownFull = ref(false);
const isFull = computed(() => (props.managedFullscreen ? props.fullscreen : ownFull.value));
const following = computed(() => Boolean(props.sync?.following));
/** Nothing to look at (an audio file): the controls stay, picture in picture has nothing to show */
const noPicture = ref(false);
const canPip =
    typeof document !== 'undefined' && 'pictureInPictureEnabled' in document && document.pictureInPictureEnabled;

function refresh() {
    const v = video.value;
    if (!v) return;
    paused.value = v.paused;
    ended.value = v.ended;
    duration.value = v.duration;
    volume.value = v.volume;
    muted.value = v.muted;
    rate.value = Math.round(v.playbackRate * 100) / 100;
    ready.value = v.readyState;
    seeking.value = v.seeking;
    if (v.paused || v.readyState >= 3) wants.value = false;
}

// ---- Loading: the loader after 250 ms of waiting, so a short wait doesn't flash it ----

const dragging = ref(false);
const busy = computed(() => {
    // Scrubbing: the bubble says where, the frames follow; no loader over them
    if (error.value || !props.source || dragging.value) return false;
    // Sync: the driver's start waits for the others (both sides show the loader)
    if (syncHolding.value || props.sync?.held?.()) return true;
    if (seeking.value) return true;
    if (!paused.value && !ended.value && ready.value < 3) return true;
    return ready.value < 3 && (wants.value || (following.value && ready.value < 1));
});
const spinner = ref(false);
let spinTimer: ReturnType<typeof setTimeout> | undefined;
watch(busy, (b) => {
    clearTimeout(spinTimer);
    if (b) spinTimer = setTimeout(() => (spinner.value = true), 250);
    else spinner.value = false;
});

// ---- Sources (the app's loader first, when it has one) ----

let handle: SourceHandle | null = null;
const levels = ref<LevelChoice[]>([]);
const level = ref(-1);
/** Counts loads: a loader answering after the source changed is too late */
let loads = 0;

async function load(s: PlayerSource | null, resumeAt = 0, play = false) {
    const n = ++loads;
    handle?.destroy?.();
    handle = null;
    levels.value = [];
    level.value = -1;
    error.value = null;
    noPicture.value = false;
    const v = video.value;
    if (!v || !s) return;
    if (props.loadSource) {
        let h: SourceHandle | null | undefined | void;
        try {
            h = await props.loadSource({
                video: v,
                source: s,
                // Following someone: load where they are, not from the start
                startAt: resumeAt > 0 ? resumeAt : (props.sync?.startAt?.() ?? -1),
                setLevels: (ls) => {
                    if (n === loads) levels.value = levelChoices(ls, kt('playerUnknown'));
                },
                fail: () => {
                    if (n === loads) void fail();
                },
            });
        } catch {
            if (n === loads) void fail();
            return;
        }
        if (n !== loads) return h?.destroy?.();
        handle = h ?? null;
    }
    const resume = () => {
        if (resumeAt > 0) v.currentTime = resumeAt;
        if (play) start();
    };
    v.addEventListener('loadedmetadata', resume, { once: true });
    // A handle means the loader attached the source itself
    if (!handle) {
        v.src = s.src;
        v.load();
    }
    if (props.autoplay && !resumeAt && !following.value) {
        intro.value = true;
        start();
    }
}

function setLevel(i: number) {
    level.value = i;
    handle?.setLevel?.(i);
}

watch(
    () => props.source,
    (s, old) => {
        const v = video.value;
        const keep = old && v ? v.currentTime : 0;
        void load(s, keep, Boolean(old && v && !v.paused));
    },
    { flush: 'post' }
);
onMounted(() => {
    const v = video.value;
    if (v) {
        const p = readPrefs();
        v.volume = p.volume;
        v.muted = p.muted;
    }
    void load(props.source);
    refresh();
});

/** Why it failed: the server's own words when it said something (its errors are for people). */
async function fail() {
    if (error.value) return;
    const v = video.value;
    const at = v?.currentTime ?? 0;
    error.value = hint.value;
    failedAt = at;
    const src = props.source?.src;
    if (!src || !src.startsWith('/')) return;
    try {
        const r = await fetch(src, { headers: { range: 'bytes=0-1' }, credentials: 'same-origin' });
        if (r.ok) return;
        const b = (await r.json().catch(() => null)) as { detail?: unknown } | null;
        if (typeof b?.detail === 'string' && error.value) error.value = b.detail;
    } catch {
        // offline or unreachable: the hint stays
    }
}
let failedAt = 0;
function retry() {
    void load(props.source, failedAt, true);
    wants.value = true;
}
function onVideoError() {
    // A loader reporting its own errors may recover; a plain source failing is final
    if (!handle?.ownErrors) void fail();
}

// ---- Playing ----

let autoMuted = false;
/** Plays; a browser refusing the sound (no tap yet) gets it muted. */
function start() {
    const v = video.value;
    if (!v) return;
    wants.value = true;
    const refused = () => {
        wants.value = false;
        intro.value = false;
    };
    v.play().catch((e: unknown) => {
        if ((e as Error)?.name !== 'NotAllowedError' || v.muted) return refused();
        v.muted = true;
        autoMuted = true;
        v.play().catch(refused);
    });
}
function toggle() {
    const v = video.value;
    if (!v || following.value) return;
    // A held start shows as playing: its button pauses (the start is called off)
    if (syncHolding.value) props.sync?.cancelHold?.();
    else if (v.paused || v.ended) start();
    else v.pause();
    poke();
}
function seekTo(t: number) {
    const v = video.value;
    if (!v || !Number.isFinite(t)) return;
    const d = v.duration;
    v.currentTime = Math.max(0, Number.isFinite(d) ? Math.min(d - 0.05, t) : t);
    paint();
}
const seekBy = (s: number) => video.value && seekTo(video.value.currentTime + s);

function setVolume(x: number) {
    const v = video.value;
    if (!v) return;
    v.volume = clamp01(x);
    v.muted = v.volume === 0;
    autoMuted = false;
    savePrefs({ volume: v.volume || volume.value, muted: v.muted });
}
function toggleMute() {
    const v = video.value;
    if (!v) return;
    v.muted = !v.muted;
    if (!v.muted && v.volume === 0) v.volume = 0.5;
    // The sound the browser refused (autoplay): this tap is the gesture it waited for
    if (!v.muted && autoMuted && v.paused === false) void v.play().catch(() => {});
    autoMuted = false;
    savePrefs({ volume: v.volume, muted: v.muted });
    poke();
}
function setRate(r: number) {
    if (video.value) video.value.playbackRate = r;
}

const playIcon = computed<IconName>(() => (ended.value ? 'replay' : looksPaused.value ? 'play' : 'pause'));
const playLabel = computed(() =>
    ended.value ? kt('playerReplay') : looksPaused.value ? kt('playerPlay') : kt('playerPause')
);
const playTip = computed(() => (ended.value ? playLabel.value : `${playLabel.value} (K)`));
const spoken = (total: string) => kt('ofTotal', total);

// ---- Full screen, picture in picture ----

async function toggleFull() {
    if (props.managedFullscreen) return emit('fullscreen');
    const r = root.value;
    const v = video.value as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | undefined;
    if (!r || !v) return;
    if (document.fullscreenElement) return void document.exitFullscreen().catch(() => {});
    if (r.requestFullscreen && document.fullscreenEnabled) {
        try {
            await r.requestFullscreen({ navigationUI: 'hide' });
            // A wide video on a phone turns the screen (where the browser allows it)
            const o = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
            if (matchMedia('(pointer: coarse)').matches && v.videoWidth > v.videoHeight)
                await o.lock?.('landscape').catch(() => {});
        } catch {
            v.webkitEnterFullscreen?.();
        }
    } else v.webkitEnterFullscreen?.();
}
function onFsChange() {
    ownFull.value = Boolean(root.value && document.fullscreenElement === root.value);
    closeMenu(false);
}
async function togglePip() {
    const v = video.value;
    if (!v) return;
    try {
        if (document.pictureInPictureElement) await document.exitPictureInPicture();
        else await v.requestPictureInPicture();
    } catch {
        // refused (no video frame yet): nothing changes
    }
}

// ---- Controls shown or hidden ----

const shown = ref(true);
/** A video starting by itself: nothing but the loader until it plays, then straight into the
 *  picture with the controls hidden (they come with the first touch or mouse move). Ends early
 *  when the browser refuses to start it (the play button is needed then) or on an error. */
const intro = ref(false);
/** What the player shows: a held start (Sync) loads, it is not a pause (pause icon, no play button,
 *  the toolbar hiding as in playback) */
const looksPaused = computed(() => paused.value && !syncHolding.value);
const showing = computed(
    // A held start pauses the video for a moment: it is loading, not paused (no controls for it)
    () =>
        !following.value &&
        (!intro.value || Boolean(error.value)) &&
        (shown.value ||
            noPicture.value ||
            looksPaused.value ||
            ended.value ||
            Boolean(error.value) ||
            menu.value !== null ||
            dragging.value)
);
let hideTimer: ReturnType<typeof setTimeout> | undefined;
let overBar = false;
const barEnter = (e: PointerEvent) => e.pointerType === 'mouse' && (overBar = true);
const barLeave = () => (overBar = false);
function poke() {
    intro.value = false;
    shown.value = true;
    clearTimeout(hideTimer);
    hideTimer = setTimeout(maybeHide, 2500);
    kick();
}
function maybeHide() {
    const focusIn = (props.barIn ?? root.value)?.querySelector('.m3p-bar :focus-visible');
    if (overBar || focusIn || menu.value || dragging.value) return poke();
    shown.value = false;
}
watch(showing, (s) => {
    emit('chrome', s);
    kick();
});
watch(looksPaused, (p) => !p && !intro.value && poke());
// Started by itself: once frames really play (not when play is only asked for), into the picture
// with the controls hidden
watch(
    () => !paused.value && ready.value >= 3 && !seeking.value,
    (going) => {
        if (!going || !intro.value) return;
        intro.value = false;
        shown.value = false;
        clearTimeout(hideTimer);
    }
);

// ---- Taps and clicks on the picture ----

let lastTap = { t: 0, x: 0 };
let before = true;
let streak: { side: 'back' | 'forward'; until: number; total: number } | null = null;
const fx = ref<{ side: 'back' | 'forward'; total: number; n: number } | null>(null);
let fxTimer: ReturnType<typeof setTimeout> | undefined;
let fxN = 0;

/** A tap or click on the picture (from its own listeners, or from the viewer holding the pointer). */
function tap(e: { clientX: number; clientY: number; pointerType: string; target?: EventTarget | null }) {
    if (following.value || error.value) return;
    const r = root.value?.getBoundingClientRect();
    if (!r) return;
    const now = performance.now();
    const double = now - lastTap.t < 300 && Math.abs(e.clientX - lastTap.x) < 80;
    lastTap = { t: double ? 0 : now, x: e.clientX };
    if (e.pointerType === 'mouse') {
        // A double click: full screen, and the first click's play/pause undone
        if (double) {
            toggle();
            void toggleFull();
        } else toggle();
        return;
    }
    const side = tapSide(e.clientX, r.left, r.width);
    // Taps keep coming on the side being skipped: each one adds 10 s
    if (streak && now < streak.until && side === streak.side) return skipTap(side);
    if (double) {
        shown.value = before;
        if (side === 'middle') return void toggleFull();
        return skipTap(side);
    }
    before = showing.value;
    if (showing.value && !looksPaused.value) {
        shown.value = false;
        clearTimeout(hideTimer);
    } else poke();
}
function skipTap(side: 'back' | 'forward') {
    const now = performance.now();
    if (!streak || streak.side !== side || now > streak.until) streak = { side, until: 0, total: 0 };
    streak.until = now + 700;
    streak.total += 10;
    seekBy(side === 'back' ? -10 : 10);
    fx.value = { side, total: streak.total, n: ++fxN };
    clearTimeout(fxTimer);
    fxTimer = setTimeout(() => (fx.value = null), 700);
    void nextTick(() => {
        const chip = root.value?.querySelector('.m3p-fx .chip');
        if (chip) animate(chip, [{ scale: 0.8 }, { scale: 1 }], 'fastSpatial', { fill: 'none' });
    });
}

let downAt: { x: number; y: number; id: number } | null = null;
function surfaceDown(e: PointerEvent) {
    if (props.delegateTaps || e.button > 0 || (e.target as HTMLElement).closest('button, .m3p-bar, .m3p-err')) return;
    downAt = { x: e.clientX, y: e.clientY, id: e.pointerId };
}
function surfaceUp(e: PointerEvent) {
    const d = downAt;
    downAt = null;
    if (!d || d.id !== e.pointerId || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 10) return;
    tap(e);
}
function onMouseMove(e: PointerEvent) {
    if (e.pointerType === 'mouse') poke();
}

// ---- The seek slider: painted outside Vue ----

let raf = 0;
let lastSec = -1;
let lastDur = NaN;
let dragFrac: number | null = null;
let hoverFrac: number | null = null;
const hovering = ref(false);

function paint() {
    const v = video.value;
    const r = root.value;
    if (!v || !r) return;
    const d = v.duration;
    const known = Number.isFinite(d) && d > 0;
    const t = dragFrac !== null && known ? dragFrac * d : v.currentTime;
    const p = known ? clamp01(t / d) : 0;
    const own = props.barIn;
    own?.style.setProperty('--p', p.toFixed(5));
    r.style.setProperty('--p', p.toFixed(5));
    const b = Math.max(p, bufferedFraction(rangesOf(v.buffered), v.currentTime, d)).toFixed(5);
    r.style.setProperty('--b', b);
    own?.style.setProperty('--b', b);
    const bf = dragFrac ?? hoverFrac;
    if (bf !== null && bubbleEl.value) {
        r.style.setProperty('--bx', bf.toFixed(5));
        own?.style.setProperty('--bx', bf.toFixed(5));
        bubbleEl.value.textContent = formatTime(known ? bf * d : 0, d);
    }
    const sec = Math.floor(t);
    if (sec === lastSec && (d === lastDur || (Number.isNaN(d) && Number.isNaN(lastDur)))) return;
    lastSec = sec;
    lastDur = d;
    if (curEl.value) curEl.value.textContent = formatTime(t, d);
    const s = seekEl.value;
    if (s) {
        s.setAttribute('aria-valuenow', String(sec));
        s.setAttribute('aria-valuemax', String(known ? Math.floor(d) : 0));
        s.setAttribute('aria-valuetext', timeText(t, d, spoken));
    }
}
function frame() {
    paint();
    const v = video.value;
    // In the parent's bar the line can show while the buttons over the picture don't
    const seen = showing.value || following.value || Boolean(props.barIn && !props.barIn.closest('[inert]'));
    raf = v && ((!v.paused && seen) || dragging.value) ? requestAnimationFrame(frame) : 0;
}
function kick() {
    if (!raf) raf = requestAnimationFrame(frame);
}

let seekThrottle = 0;
function seekPointer(e: PointerEvent) {
    const s = seekEl.value?.getBoundingClientRect();
    return s ? fractionAt(e.clientX, s.left, s.width) : 0;
}
function seekDown(e: PointerEvent) {
    if (following.value || e.button > 0) return;
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragging.value = true;
    dragFrac = seekPointer(e);
    poke();
    kick();
}
function seekMove(e: PointerEvent) {
    if (dragging.value) {
        dragFrac = seekPointer(e);
        // A plain file shows the frame under the finger; a stream (and a shared playback being driven)
        // waits for the release, each jump being a load (and a jump for everyone following)
        const v = video.value;
        if (v && !handle?.streaming && !props.sync?.leading && performance.now() - seekThrottle > 200) {
            seekThrottle = performance.now();
            if (Number.isFinite(v.duration)) v.currentTime = dragFrac * v.duration;
        }
        return;
    }
    if (e.pointerType === 'mouse') {
        hoverFrac = seekPointer(e);
        hovering.value = true;
        paint();
    }
}
function seekUp(e: PointerEvent) {
    if (!dragging.value) return;
    const v = video.value;
    const f = seekPointer(e);
    dragFrac = null;
    dragging.value = false;
    if (v && Number.isFinite(v.duration)) seekTo(f * v.duration);
    poke();
}
function seekLeave() {
    hoverFrac = null;
    hovering.value = false;
}
function seekKey(e: KeyboardEvent) {
    const v = video.value;
    if (!v || following.value) return;
    const d = Number.isFinite(v.duration) ? v.duration : 0;
    const by: Record<string, number> = {
        ArrowRight: 5,
        ArrowUp: 5,
        ArrowLeft: -5,
        ArrowDown: -5,
        PageUp: d / 10,
        PageDown: -d / 10,
    };
    if (e.key in by) seekBy(by[e.key]!);
    else if (e.key === 'Home') seekTo(0);
    else if (e.key === 'End') seekTo(d);
    else return;
    e.preventDefault();
    e.stopPropagation();
    poke();
}

// ---- Volume slider (wide players) ----

const volEl = ref<HTMLElement>();
let volDrag = false;
function volAt(e: PointerEvent) {
    const r = volEl.value?.getBoundingClientRect();
    return r ? fractionAt(e.clientX, r.left, r.width) : 0;
}
function volDown(e: PointerEvent) {
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    volDrag = true;
    setVolume(volAt(e));
}
const volMove = (e: PointerEvent) => volDrag && setVolume(volAt(e));
const volUp = () => (volDrag = false);
function volKey(e: KeyboardEvent) {
    const by: Record<string, number> = { ArrowRight: 0.05, ArrowUp: 0.05, ArrowLeft: -0.05, ArrowDown: -0.05 };
    if (e.key in by) setVolume((muted.value ? 0 : volume.value) + by[e.key]!);
    else if (e.key === 'Home') setVolume(0);
    else if (e.key === 'End') setVolume(1);
    else return;
    e.preventDefault();
    e.stopPropagation();
}
const shownVolume = computed(() => (muted.value ? 0 : volume.value));
const volIcon = computed<IconName>(() =>
    muted.value || volume.value === 0 ? 'volumeOff' : volume.value < 0.5 ? 'volumeDown' : 'volume'
);

// ---- Menus: speed and quality (in the top layer, so they show past the player's edges) ----

const menu = ref<'speed' | 'quality' | null>(null);
const menuOn = ref(false);
const menuPos = ref<Record<string, string>>({});
let menuBtn: HTMLElement | null = null;
async function openMenu(which: 'speed' | 'quality', e: MouseEvent) {
    if (menu.value === which) return closeMenu();
    menuBtn = e.currentTarget as HTMLElement;
    menu.value = which;
    // Above the button when it fits (a phone's small player rarely leaves room), else where there is more
    const b = menuBtn.getBoundingClientRect();
    const need = (which === 'speed' ? SPEEDS.length : levels.value.length + 1) * 48 + 16;
    const above = b.top - 16;
    const below = innerHeight - b.bottom - 16;
    const up = need <= above || above >= below;
    menuPos.value = {
        right: `${Math.max(8, innerWidth - b.right)}px`,
        ...(up
            ? { bottom: `${innerHeight - b.top + 8}px`, maxHeight: `${above}px`, transformOrigin: 'bottom right' }
            : { top: `${b.bottom + 8}px`, maxHeight: `${below}px`, transformOrigin: 'top right' }),
    };
    await nextTick();
    const m = menuEl.value;
    if (!m) return;
    try {
        m.showPopover?.();
    } catch {
        // no popover support: it shows in place
    }
    requestAnimationFrame(() => (menuOn.value = true));
    m.querySelector<HTMLElement>('[aria-checked="true"]')?.focus({ preventScroll: true });
    document.addEventListener('pointerdown', outside, true);
}
function closeMenu(refocus = true) {
    if (!menu.value) return;
    menuOn.value = false;
    document.removeEventListener('pointerdown', outside, true);
    const m = menuEl.value;
    const which = menu.value;
    setTimeout(() => {
        if (menu.value !== which) return;
        menu.value = null;
        try {
            if (m?.matches(':popover-open')) m.hidePopover();
        } catch {
            // gone with the player
        }
    }, 160);
    if (refocus) menuBtn?.focus({ preventScroll: true });
    poke();
}
function outside(e: Event) {
    const t = e.target as Node;
    if (!menuEl.value?.contains(t) && !menuBtn?.contains(t)) closeMenu(false);
}
function menuKey(e: KeyboardEvent) {
    const items = [...(menuEl.value?.querySelectorAll<HTMLElement>('[role^="menuitem"]') ?? [])];
    const i = items.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'Escape') closeMenu();
    else if (e.key === 'ArrowDown') items[(i + 1) % items.length]?.focus();
    else if (e.key === 'ArrowUp') items[(i - 1 + items.length) % items.length]?.focus();
    else if (e.key === 'Tab') closeMenu(false);
    else return e.stopPropagation();
    if (e.key !== 'Tab') e.preventDefault();
    e.stopPropagation();
}
function pickSpeed(r: number) {
    setRate(r);
    closeMenu();
}
function pickLevel(i: number) {
    setLevel(i);
    closeMenu();
}
const levelName = computed(() =>
    level.value < 0 ? kt('playerAuto') : (levels.value.find((l) => l.i === level.value)?.label ?? kt('playerAuto'))
);

// ---- Keys ----

function run(a: KeyAction) {
    const v = video.value;
    if (!v) return;
    if (a.do === 'toggle') toggle();
    else if (a.do === 'seek') seekBy(a.by);
    else if (a.do === 'to') seekTo(a.fraction * (Number.isFinite(v.duration) ? v.duration : 0));
    else if (a.do === 'volume') setVolume((v.muted ? 0 : v.volume) + a.by);
    else if (a.do === 'mute') toggleMute();
    else if (a.do === 'fullscreen') void toggleFull();
    poke();
}
const PRESSABLE = 'button, a, [role="button"], [role="menuitem"], [role="menuitemradio"]';
const OWN_KEYS =
    'input, textarea, select, [contenteditable=""], [contenteditable="true"], [role="slider"], [role="radio"], [role="tab"], [role="option"], [role="menu"]';
/** A key for the player: true when it did something (the caller then stops it). */
function handleKey(e: KeyboardEvent): boolean {
    if (following.value || error.value || e.defaultPrevented) return false;
    const t = e.target as HTMLElement | null;
    if (t?.closest?.(OWN_KEYS)) return false;
    // Space and Enter press the focused button, as everywhere
    if ((e.key === ' ' || e.key === 'Enter') && t?.closest?.(PRESSABLE)) return false;
    const a = keyAction(e);
    if (!a) return false;
    run(a);
    return true;
}
function onKey(e: KeyboardEvent) {
    if (handleKey(e)) {
        e.preventDefault();
        e.stopPropagation();
    }
}
function onPageKey(e: KeyboardEvent) {
    if (!props.pageKeys || document.querySelector('dialog[open]')) return;
    const t = e.target as HTMLElement | null;
    if (t && root.value?.contains(t)) return;
    if (props.keysOff && t?.closest?.(props.keysOff)) return;
    // Letters and arrows on a focused button elsewhere are still the player's; typing is not
    onKey(e);
}

// ---- Wiring ----

// The layout follows the player's own width (a portrait video in the viewer is narrow on any screen)
const compact = ref(false);
const roomy = ref(true);
/** The toolbar without the play buttons and the volume slider: play and the skips stand on the picture */
const short = computed(() => compact.value || props.barIn !== undefined);
const narrowRo =
    typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver((es) => {
              const w = es[0]?.contentRect.width ?? 600;
              compact.value = w < 560;
              roomy.value = w >= 400;
          })
        : null;
const lift = computed(() => (showing.value ? 1 : 0));

onMounted(() => {
    if (root.value) narrowRo?.observe(root.value);
    document.addEventListener('fullscreenchange', onFsChange);
    window.addEventListener('keydown', onPageKey);
    // Controls shown at first, except for a video starting by itself (only the loader then)
    if (!intro.value) poke();
});
onBeforeUnmount(() => {
    loads++;
    handle?.destroy?.();
    narrowRo?.disconnect();
    cancelAnimationFrame(raf);
    clearTimeout(hideTimer);
    clearTimeout(spinTimer);
    clearTimeout(fxTimer);
    document.removeEventListener('fullscreenchange', onFsChange);
    document.removeEventListener('pointerdown', outside, true);
    window.removeEventListener('keydown', onPageKey);
    if (root.value && document.fullscreenElement === root.value) void document.exitFullscreen().catch(() => {});
});

let fixing = false;
function onMeta() {
    const v0 = video.value;
    // A webm recorded by a browser (a phone's clip) has no length written in it: a jump far past its
    // end makes the browser find it, then back to the start. Not for a stream (a live one has none)
    if (v0 && v0.duration === Infinity && !handle && !following.value && !fixing && v0.currentTime === 0) {
        fixing = true;
        v0.currentTime = 1e101;
        return;
    }
    if (fixing && v0 && Number.isFinite(v0.duration)) {
        fixing = false;
        v0.currentTime = 0;
    }
    refresh();
    paint();
    const v = video.value;
    if (v && v.readyState >= 1) noPicture.value = !v.videoWidth;
    if (v?.videoWidth && v.videoHeight) emit('size', v.videoWidth, v.videoHeight);
}
function onProgress() {
    if (!raf) paint();
}

defineExpose({ video, tap, handleKey, pause: () => video.value?.pause() });
</script>

<template>
    <div
        ref="root"
        class="m3p"
        :class="{
            compact,
            roomy,
            idle: !showing && !looksPaused && !following,
            full: isFull,
            following,
            hosted: barIn !== undefined,
            shown: showing && !error,
        }"
        :style="{ '--lift': lift }"
        tabindex="0"
        role="region"
        :aria-label="label ?? kt('playerLabel')"
        @keydown="onKey"
        @pointerdown="surfaceDown"
        @pointerup="surfaceUp"
        @pointermove="onMouseMove"
    >
        <video
            ref="video"
            class="m3p-video"
            :poster="poster"
            :loop="loop"
            playsinline
            disableremoteplayback
            x-webkit-airplay="deny"
            preload="metadata"
            @loadedmetadata="onMeta"
            @durationchange="onMeta"
            @loadstart="refresh"
            @loadeddata="refresh"
            @canplay="refresh"
            @canplaythrough="refresh"
            @play="refresh"
            @playing="refresh"
            @pause="refresh"
            @waiting="refresh"
            @stalled="refresh"
            @seeking="(refresh(), paint())"
            @seeked="(refresh(), paint())"
            @ended="refresh"
            @emptied="refresh"
            @ratechange="refresh"
            @volumechange="refresh"
            @timeupdate="onProgress"
            @progress="onProgress"
            @error="onVideoError"
            @enterpictureinpicture="pip = true"
            @leavepictureinpicture="pip = false"
        />

        <!-- A double tap's jump: the side lights up, the chip counts the seconds -->
        <Transition name="m3p-fade">
            <div v-if="fx" :key="fx.side" class="m3p-fx" :class="fx.side" aria-hidden="true">
                <span class="chip"
                    ><Icon :name="fx.side === 'back' ? 'rewind' : 'forward'" :size="20" filled />
                    {{ kt('playerSeconds', String(fx.total)) }}</span
                >
            </div>
        </Transition>

        <!-- The middle: the loader, or the big play button (with ±10 s on a small player) -->
        <div class="m3p-center">
            <Transition name="m3p-fade">
                <div v-if="spinner" class="m3p-spin" aria-live="polite">
                    <ShapeLoader contained :label="kt('playerLoading')" />
                </div>
                <div v-else-if="showing && !error && source && (short || looksPaused || ended)" class="m3p-mid">
                    <button
                        v-if="short"
                        v-tip="`${kt('playerBack10Short')} (J)`"
                        type="button"
                        class="m3p-btn tonal mid st"
                        :aria-label="kt('playerBack10')"
                        @click.stop="(seekBy(-10), poke())"
                    >
                        <Icon name="skipBack" :size="26" />
                    </button>
                    <button
                        v-tip="playTip"
                        type="button"
                        class="m3p-big st"
                        :class="{ playing: !looksPaused && !ended }"
                        :aria-label="playLabel"
                        @click.stop="toggle"
                    >
                        <Icon :name="playIcon" :size="compact ? 32 : 40" filled />
                    </button>
                    <button
                        v-if="short"
                        v-tip="`${kt('playerForward10Short')} (L)`"
                        type="button"
                        class="m3p-btn tonal mid st"
                        :aria-label="kt('playerForward10')"
                        @click.stop="(seekBy(10), poke())"
                    >
                        <Icon name="skipForward" :size="26" />
                    </button>
                </div>
            </Transition>
        </div>

        <!-- It can't play: what happened, and Retry -->
        <Transition name="m3p-fade">
            <div v-if="error" class="m3p-errwrap">
                <div class="m3p-err no-swipe" role="alert">
                    <Icon name="error" :size="28" class="err-icon" />
                    <p>{{ error }}</p>
                    <p v-if="error !== hint" class="small muted">{{ hint }}</p>
                    <button type="button" class="btn btn-tonal st" @click.stop="retry">
                        <Icon name="reset" :size="18" /> {{ kt('playerRetry') }}
                    </button>
                </div>
            </div>
        </Transition>

        <!-- Following someone: only where the video is, nothing to press -->
        <div v-if="following" class="m3p-line" aria-hidden="true"><span /></div>

        <!-- The floating toolbar -->
        <Teleport v-else :to="barIn" :disabled="!barIn">
            <div
                class="m3p-bar no-swipe"
                :class="{ line: barIn !== undefined }"
                :inert="(!showing && barIn === undefined) || Boolean(error)"
                @pointerenter="barEnter"
                @pointerleave="barLeave"
                @focusin="poke"
            >
                <span v-if="barIn !== undefined" ref="curEl" class="m3p-time small">0:00</span>
                <div
                    ref="seekEl"
                    class="m3p-seek"
                    :class="{ drag: dragging, hover: hovering }"
                    role="slider"
                    tabindex="0"
                    :aria-label="kt('playerSeek')"
                    aria-valuemin="0"
                    aria-valuemax="0"
                    aria-valuenow="0"
                    aria-valuetext="0:00"
                    @pointerdown="seekDown"
                    @pointermove="seekMove"
                    @pointerup="seekUp"
                    @pointercancel="seekUp"
                    @pointerleave="seekLeave"
                    @keydown="seekKey"
                >
                    <span class="trk buf" />
                    <span class="trk act" />
                    <span class="trk inact" />
                    <span class="stop" />
                    <span class="handle" />
                    <span
                        ref="bubbleEl"
                        class="bubble"
                        :class="{ on: dragging || hovering, ghost: hovering && !dragging }"
                        aria-hidden="true"
                    />
                </div>
                <div class="m3p-row">
                    <button
                        v-if="!short"
                        v-tip="playTip"
                        type="button"
                        class="m3p-btn play st"
                        :class="{ playing: !looksPaused && !ended }"
                        :aria-label="playLabel"
                        @click="toggle"
                    >
                        <Icon :name="playIcon" filled />
                    </button>
                    <template v-if="!short">
                        <button
                            v-tip="`${kt('playerBack10Short')} (J)`"
                            type="button"
                            class="m3p-btn st"
                            :aria-label="kt('playerBack10')"
                            @click="seekBy(-10)"
                        >
                            <Icon name="skipBack" />
                        </button>
                        <button
                            v-tip="`${kt('playerForward10Short')} (L)`"
                            type="button"
                            class="m3p-btn st"
                            :aria-label="kt('playerForward10')"
                            @click="seekBy(10)"
                        >
                            <Icon name="skipForward" />
                        </button>
                    </template>
                    <button
                        v-if="!short"
                        v-tip="`${muted ? kt('playerUnmute') : kt('playerMute')} (M)`"
                        type="button"
                        class="m3p-btn st"
                        :aria-label="muted ? kt('playerUnmute') : kt('playerMute')"
                        @click="toggleMute"
                    >
                        <Icon :name="volIcon" />
                    </button>
                    <div
                        v-if="!short"
                        ref="volEl"
                        class="m3p-vol"
                        role="slider"
                        tabindex="0"
                        :aria-label="kt('playerVolume')"
                        aria-valuemin="0"
                        aria-valuemax="100"
                        :aria-valuenow="Math.round(shownVolume * 100)"
                        :aria-valuetext="`${Math.round(shownVolume * 100)} %`"
                        :style="{ '--v': shownVolume }"
                        @pointerdown="volDown"
                        @pointermove="volMove"
                        @pointerup="volUp"
                        @pointercancel="volUp"
                        @keydown="volKey"
                    >
                        <span class="trk act" />
                        <span class="trk inact" />
                        <span class="handle" />
                    </div>
                    <span v-if="barIn !== undefined" class="m3p-time small">{{ formatTime(duration, duration) }}</span>
                    <span v-else class="m3p-time small"
                        ><span ref="curEl">0:00</span> / {{ formatTime(duration, duration) }}</span
                    >
                    <span v-if="barIn === undefined" class="grow" />
                    <button
                        v-if="short"
                        v-tip="muted ? kt('playerUnmute') : kt('playerMute')"
                        type="button"
                        class="m3p-btn st"
                        :aria-label="muted ? kt('playerUnmute') : kt('playerMute')"
                        @click="toggleMute"
                    >
                        <Icon :name="volIcon" />
                    </button>
                    <button
                        v-tip="kt('playerSpeed')"
                        type="button"
                        class="m3p-btn st"
                        :class="{ on: menu === 'speed', label: rate !== 1 }"
                        :aria-label="kt('playerPlaybackSpeed')"
                        :aria-expanded="menu === 'speed'"
                        @click="openMenu('speed', $event)"
                    >
                        <Icon v-if="rate === 1" name="speed" />
                        <span v-else class="rate">{{ rate }}×</span>
                    </button>
                    <button
                        v-if="levels.length"
                        v-tip="kt('playerQualityIs', levelName)"
                        type="button"
                        class="m3p-btn st"
                        :class="{ on: menu === 'quality' }"
                        :aria-label="kt('playerQuality')"
                        :aria-expanded="menu === 'quality'"
                        @click="openMenu('quality', $event)"
                    >
                        <Icon name="quality" :filled="level >= 0" />
                    </button>
                    <button
                        v-if="canPip && !noPicture && (!short || roomy)"
                        v-tip="pip ? kt('playerLeavePip') : kt('playerPip')"
                        type="button"
                        class="m3p-btn st"
                        :class="{ on: pip }"
                        :aria-label="pip ? kt('playerLeavePip') : kt('playerPip')"
                        @click="togglePip"
                    >
                        <Icon name="pip" :filled="pip" />
                    </button>
                    <button
                        v-if="barIn === undefined"
                        v-tip="`${isFull ? kt('playerLeaveFullscreen') : kt('playerFullscreen')} (F)`"
                        type="button"
                        class="m3p-btn st"
                        :aria-label="isFull ? kt('playerLeaveFullscreen') : kt('playerFullscreen')"
                        @click="toggleFull"
                    >
                        <Icon :name="isFull ? 'fullscreenExit' : 'fullscreen'" />
                    </button>
                </div>
            </div>
        </Teleport>

        <div
            v-if="menu"
            ref="menuEl"
            class="m3p-menu"
            :class="{ on: menuOn }"
            :style="menuPos"
            popover="manual"
            role="menu"
            :aria-label="menu === 'speed' ? kt('playerPlaybackSpeed') : kt('playerQuality')"
            @keydown="menuKey"
        >
            <template v-if="menu === 'speed'">
                <button
                    v-for="s in SPEEDS"
                    :key="s"
                    type="button"
                    role="menuitemradio"
                    class="item st"
                    :aria-checked="rate === s"
                    @click="pickSpeed(s)"
                >
                    <span class="tick"><Icon v-if="rate === s" name="check" :size="20" /></span>
                    {{ speedLabel(s, kt('playerNormal')) }}
                </button>
            </template>
            <template v-else>
                <button
                    type="button"
                    role="menuitemradio"
                    class="item st"
                    :aria-checked="level < 0"
                    @click="pickLevel(-1)"
                >
                    <span class="tick"><Icon v-if="level < 0" name="check" :size="20" /></span>
                    {{ kt('playerAuto') }}
                </button>
                <button
                    v-for="l in levels"
                    :key="l.i"
                    type="button"
                    role="menuitemradio"
                    class="item st"
                    :aria-checked="level === l.i"
                    @click="pickLevel(l.i)"
                >
                    <span class="tick"><Icon v-if="level === l.i" name="check" :size="20" /></span>
                    {{ l.label }}
                </button>
            </template>
        </div>
    </div>
</template>

<style scoped>
/* The player fills its parent; the video always on black (--stage: the app's viewer black, else black) */
.m3p {
    --bar-h: 100px;
    --btn: 40px;
    position: relative;
    width: 100%;
    height: 100%;
    overflow: hidden;
    background: var(--stage, #000);
    color: var(--on-surface);
    outline-offset: -3px;
    user-select: none;
    -webkit-user-select: none;
    container-type: size;
}
.m3p.compact {
    --bar-h: 84px;
}
@media (pointer: coarse) {
    .m3p {
        --btn: 48px;
    }
}
.m3p.idle {
    cursor: none;
}
.m3p.full {
    border-radius: 0;
}
.m3p-video {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: contain;
    display: block;
    background: var(--stage, #000);
}

/* The middle: centred on the picture, lifted above the toolbar while it shows */
.m3p-center {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    pointer-events: none;
    translate: 0 calc(var(--lift) * (var(--bar-h) + var(--m3p-bottom, 0px)) / -2);
    transition: translate 0.3s var(--ease);
}
/* The toolbar is elsewhere: in the picture's very middle, unless what lies over its bottom comes near */
.hosted .m3p-center {
    translate: 0 max(40px - 50cqh, min(0px, 50cqh - 48px - var(--m3p-bottom, 0px)));
}
.m3p-center > * {
    grid-area: 1 / 1;
}
.m3p-mid {
    display: flex;
    align-items: center;
    gap: 24px;
    pointer-events: auto;
}
.m3p-spin {
    display: grid;
    justify-items: center;
    gap: 20px;
}
.m3p-spin :deep(.shape-loader) {
    scale: 1.5;
}
/* The big button: a circle while paused, a rounder square while playing (M3 Expressive toggle) */
.m3p-big {
    display: grid;
    place-items: center;
    width: 80px;
    height: 80px;
    border: none;
    border-radius: 40px;
    background: var(--primary);
    color: var(--on-primary);
    box-shadow: 0 4px 16px color-mix(in srgb, var(--stage, #000) 30%, transparent);
    transition: border-radius 0.35s cubic-bezier(0.34, 1.56, 0.64, 1);
}
.m3p-big.playing {
    border-radius: 24px;
}
.compact .m3p-big {
    width: 64px;
    height: 64px;
    border-radius: 32px;
}
.compact .m3p-big.playing {
    border-radius: 20px;
}

/* Buttons of the toolbar: 40 px (48 on touch), round; the play button filled, its shape follows
   the state like the big one */
.m3p-btn {
    display: inline-grid;
    place-items: center;
    flex: none;
    width: var(--btn);
    height: var(--btn);
    border: none;
    border-radius: calc(var(--btn) / 2);
    background: transparent;
    color: var(--on-surface);
    transition:
        border-radius 0.35s cubic-bezier(0.34, 1.56, 0.64, 1),
        background 0.2s var(--ease),
        color 0.2s var(--ease);
}
.m3p-btn.play {
    background: var(--primary);
    color: var(--on-primary);
}
.m3p-btn.play.playing {
    border-radius: 12px;
}
.m3p-btn.on {
    background: var(--secc);
    color: var(--on-secc);
}
.m3p-btn.tonal {
    background: var(--secc);
    color: var(--on-secc);
}
.m3p-btn.mid {
    width: 48px;
    height: 48px;
    border-radius: 24px;
    box-shadow: 0 4px 16px color-mix(in srgb, var(--stage, #000) 30%, transparent);
}
.m3p-btn .rate {
    font-size: 13px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
}

/* The floating toolbar: the app's surface over the picture */
.m3p-bar {
    position: absolute;
    left: 12px;
    right: 12px;
    /* --m3p-bottom: what lies over the player's bottom edge (the edge-to-edge viewer's actions) */
    bottom: calc(12px + var(--m3p-bottom, 0px));
    z-index: 2;
    display: flex;
    flex-direction: column;
    padding: 4px 8px 6px;
    border-radius: 24px;
    background: color-mix(in srgb, var(--sc) 90%, transparent);
    backdrop-filter: blur(12px);
    -webkit-backdrop-filter: blur(12px);
    box-shadow: 0 4px 20px color-mix(in srgb, var(--stage, #000) 35%, transparent);
    transition:
        opacity 0.2s var(--ease),
        translate 0.3s var(--ease-decel);
}
.compact .m3p-bar {
    left: 6px;
    right: 6px;
    bottom: calc(6px + var(--m3p-bottom, 0px));
    padding: 0 4px 2px;
    border-radius: 20px;
}
.m3p:not(.shown) .m3p-bar {
    opacity: 0;
    translate: 0 12px;
    pointer-events: none;
}
/* In the parent's bar: one line, on its surface */
.m3p-bar.line {
    --btn: 44px;
    position: relative;
    inset: auto;
    flex-direction: row;
    align-items: center;
    width: 100%;
    padding: 0;
    border-radius: 0;
    background: none;
    backdrop-filter: none;
    -webkit-backdrop-filter: none;
    box-shadow: none;
}
.line .m3p-seek {
    --tk: 8px;
    --gap: 5px;
    flex: 1;
    min-width: 0;
    height: 44px;
    margin: 0;
}
.line .handle {
    height: 20px;
}
.line .m3p-seek.drag .handle {
    height: 28px;
}
.line .m3p-time {
    padding: 0 10px;
    color: var(--on-surface);
}
.line .bubble {
    bottom: calc(100% - 2px);
}
.m3p-row {
    display: flex;
    align-items: center;
    gap: 2px;
    min-width: 0;
}
.grow {
    flex: 1;
}
.m3p-time {
    padding: 0 10px;
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
    color: var(--on-sv);
}
.m3p-time > span {
    color: var(--on-surface);
}
.compact .m3p-time {
    padding-left: 8px;
}

/* M3 Expressive slider: the played part and the rest on either side of a tall thin handle, with a
   gap round it; what is loaded ahead shows in between; a stop dot at the end */
.m3p-seek,
.m3p-vol {
    --tk: 12px;
    --gap: 6px;
    position: relative;
    height: 32px;
    margin: 0 8px;
    cursor: pointer;
    touch-action: none;
    outline-offset: 0;
    border-radius: 8px;
}
.compact .m3p-seek {
    height: 30px;
    --tk: 10px;
}
.m3p-vol {
    --tk: 8px;
    --gap: 4px;
    --p: var(--v);
    --b: var(--v);
    flex: none;
    width: 84px;
    height: var(--btn);
    margin: 0 8px 0 4px;
}
.trk {
    position: absolute;
    top: 50%;
    height: var(--tk);
    translate: 0 -50%;
}
.trk.act {
    left: 0;
    width: max(0px, calc(var(--p) * 100% - var(--gap)));
    border-radius: calc(var(--tk) / 2) 2px 2px calc(var(--tk) / 2);
    background: var(--primary);
}
.trk.inact {
    left: calc(var(--p) * 100% + var(--gap));
    right: 0;
    border-radius: 2px calc(var(--tk) / 2) calc(var(--tk) / 2) 2px;
    background: var(--secc);
}
.trk.buf {
    z-index: 1;
    left: calc(var(--p) * 100% + var(--gap));
    width: max(0px, calc((var(--b) - var(--p)) * 100% - var(--gap)));
    border-radius: 2px;
    background: color-mix(in srgb, var(--primary) 38%, var(--secc));
}
.stop {
    position: absolute;
    z-index: 1;
    top: 50%;
    right: 3px;
    width: 4px;
    height: 4px;
    border-radius: 2px;
    translate: 0 -50%;
    background: var(--primary);
}
.handle {
    position: absolute;
    z-index: 2;
    top: 50%;
    left: calc(var(--p) * 100%);
    width: 4px;
    height: 24px;
    border-radius: 2px;
    translate: -50% -50%;
    background: var(--primary);
    transition:
        height 0.25s cubic-bezier(0.34, 1.56, 0.64, 1),
        width 0.25s cubic-bezier(0.34, 1.56, 0.64, 1);
}
.m3p-vol .handle {
    height: 20px;
}
.m3p-seek.drag .handle,
.m3p-vol:active .handle {
    width: 6px;
    height: 32px;
    border-radius: 3px;
}
.m3p-seek.drag {
    cursor: grabbing;
}
/* The time above the handle while scrubbing (and under the mouse while hovering) */
.bubble {
    position: absolute;
    z-index: 3;
    bottom: calc(100% + 6px);
    left: calc(var(--bx, 0) * 100%);
    padding: 6px 12px;
    border-radius: 12px;
    background: var(--on-surface);
    color: var(--surface);
    font-size: 14px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    pointer-events: none;
    translate: -50% 6px;
    scale: 0.9;
    opacity: 0;
    transition:
        opacity 0.15s var(--ease),
        translate 0.2s var(--ease-decel),
        scale 0.2s var(--ease-decel);
}
.bubble.on {
    opacity: 1;
    translate: -50% 0;
    scale: 1;
}
.bubble.ghost {
    opacity: 0.85;
}

/* Following someone's playback (sync): the progress, nothing to press */
.m3p-line {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    height: 4px;
    background: color-mix(in srgb, var(--secc) 70%, transparent);
}
.m3p-line > span {
    display: block;
    height: 100%;
    width: 100%;
    background: var(--primary);
    transform-origin: left;
    transform: scaleX(var(--p, 0));
}

/* A double tap's jump */
.m3p-fx {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 40%;
    display: grid;
    place-items: center;
    pointer-events: none;
    background: color-mix(in srgb, var(--primary) 18%, transparent);
}
.m3p-fx.back {
    left: 0;
    border-radius: 0 50% 50% 0 / 0 50% 50% 0;
}
.m3p-fx.forward {
    right: 0;
    border-radius: 50% 0 0 50% / 50% 0 0 50%;
}
.m3p-fx .chip {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 8px 14px;
    border-radius: 20px;
    background: var(--secc);
    color: var(--on-secc);
    font-size: 14px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
}

/* It can't play */
.m3p-errwrap {
    position: absolute;
    inset: 0;
    z-index: 3;
    display: grid;
    place-items: center;
    padding: 12px;
    background: color-mix(in srgb, var(--stage, #000) 50%, transparent);
}
.m3p-err {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 12px;
    max-width: 360px;
    padding: 20px 22px;
    border-radius: 28px;
    background: var(--sc);
    color: var(--on-surface);
    text-align: center;
}
.compact .m3p-err {
    gap: 8px;
    padding: 14px 16px;
    border-radius: 20px;
}
.m3p-err p {
    margin: 0;
    line-height: 1.4;
}
.m3p-err p.small {
    margin-top: -6px;
}
.compact .m3p-err p {
    font-size: 14px;
}
.compact .m3p-err p.small {
    font-size: 12px;
    margin-top: -4px;
}
.err-icon {
    color: var(--error);
}

/* The menus: an M3 menu in the top layer, above the toolbar's button */
.m3p-menu {
    position: fixed;
    inset: auto;
    margin: 0;
    min-width: 180px;
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: 8px 0;
    border: none;
    border-radius: 16px;
    background: var(--sc);
    color: var(--on-surface);
    box-shadow: 0 6px 20px color-mix(in srgb, var(--stage, #000) 30%, transparent);
    opacity: 0;
    scale: 0.92;
    transition:
        opacity 0.15s var(--ease),
        scale 0.2s var(--ease-decel);
}
.m3p-menu.on {
    opacity: 1;
    scale: 1;
}
.m3p-menu .item {
    display: flex;
    align-items: center;
    gap: 12px;
    width: 100%;
    height: 48px;
    padding: 0 20px 0 12px;
    border: none;
    background: none;
    color: var(--on-surface);
    font-size: 14px;
    font-weight: 500;
    text-align: left;
    white-space: nowrap;
}
.m3p-menu .item[aria-checked='true'] {
    background: var(--secc);
    color: var(--on-secc);
}
.tick {
    display: inline-grid;
    place-items: center;
    width: 24px;
}

.m3p-fade-enter-active,
.m3p-fade-leave-active {
    transition:
        opacity 0.2s var(--ease),
        scale 0.25s var(--ease-decel);
}
.m3p-fade-enter-from,
.m3p-fade-leave-to {
    opacity: 0;
    scale: 0.9;
}
.m3p-fx.m3p-fade-leave-active {
    transition-duration: 0.35s;
}
.m3p-fx.m3p-fade-enter-from,
.m3p-fx.m3p-fade-leave-to {
    scale: 1;
}

@media (prefers-reduced-motion: reduce) {
    .m3p-center,
    .m3p-bar,
    .m3p-big,
    .m3p-btn,
    .handle,
    .bubble,
    .m3p-menu {
        transition: none;
    }
}
</style>
