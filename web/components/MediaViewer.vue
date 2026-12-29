<script setup lang="ts">
// The full-screen viewer of Frames and Stash: pictures and videos (HLS too, with the app's player),
// one at a time, on top of everything. `index` is the item shown (null: closed); near the end of the
// list it asks for more (`more`).
//
// Layout: the picture has the screen and the controls float over it. At the top, Back, the `title` slot
// in a pill (the item's title and its place by default) and ⋮ (`more`). At the bottom, near the thumb,
// the neighbours (ViewerStrip), a video's controls and the actions (`dock`; without it, the `actions`
// slot and a Details button). A tap hides them all, a double tap or a pinch zooms where you are. On a
// wide screen the actions stand in the top bar and the picture fits between the two bars, so nothing
// covers it. Each item sits in a box sized from its known width and height (or the low-resolution
// picture's), so the full picture arriving never moves anything.
// Moving: the previous and next items are drawn either side; a sideways drag carries them with
// the finger (resisting past the ends), and on release they settle on a spring (lib/motion.ts);
// the arrows and the keyboard slide the same way. Reduced motion: a crossfade. A drag down closes.
// Full screen: the button, a double tap or `f` hides the bars (Fullscreen API when there is one);
// a tap brings them back, a double tap zooms 2× (pinch zooms too) and a drag pans; Escape leaves.
// Videos play in the kit's player (M3Player, or the app's own wrapping it: `player`): the viewer
// keeps the pointer for its swipes and hands the player its taps; the player's full screen button is
// the viewer's, and in full screen the bars come and go with the player's controls. Keys go to the
// player when it has the focus (a click on it); otherwise the arrows still move between items.
//
// Opening and closing: from a grid, the tile's thumbnail flies between the tile and the picture's
// place while the dark stage fades in (and back into the tile on closing, the tile scrolled into view
// under the viewer when it is off screen, slipping behind the phone's bottom bar); no tile: a fade.
// Transforms and opacity only (lib/viewerFlight.ts).
//
// Details: a panel on the right, opened by the Details button (`toggleDetails`), `i` or a swipe up. On a
// phone it slides over the dimmed picture (a swipe to the right, a tap beside it or Back puts it away).
// On a wide screen it stands beside the picture, which makes room on the same spring; the line on its
// left edge resizes it, by drag or arrows (a double tap puts it back), and it opens again with the next
// picture if it was left open. Its width is kept on this device (`<app id>.viewer.split.side`). On a
// fold the browser reports (lib/fold.ts) the details take the far side of the hinge instead.
// Sharing (`sync`, Stash's Sync): full screen, the bars, the zoom and the split follow the driver; a
// follower sees the driver's slide to the next item too.
//
// Numbered pages (`pageNext` / `pagePrev`): going on past the last item (or back before the first)
// turns the page: a slide naming it ("Page 4") comes in with a loader, `page` (1 or -1) asks the list
// for it, and the list's first (or last) item takes its place once the page shows the new items.
//
// Posts of several pictures (`groupAt`, Stash's Reddit galleries; lib/viewerGroups.ts): at a post's
// last (first) picture the first step only shows the next (previous) post peeking in at the edge, a
// second one goes on; the keys up and down jump from post to post. The app draws that hint, and dots when
// the strip is off (`group.dots`), in the `overlay` slot (its `group` prop). The hint is local: sharing mirrors the index alone.
//
// Slots: `title`, `dock` (all of the actions, with `toggleDetails`) or `actions` (the app's buttons, the
// Details button after them), `more` (the ⋮ menu's rows; its `inMenu` prop is true, to show labels),
// `details`, `footer` (one line over the actions, e.g. "Viewed 3 h ago"), `end` (an extra slide after the
// last item, e.g. "Last page"), `overlay` (over the stage: Stash's post dots and hint; --mv-floor is the
// height the bottom controls take, --mv-mid the middle of the picture's side).
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, useSlots, watch, type Component } from 'vue';
import Icon from './Icon.vue';
import ShapeLoader from './ShapeLoader.vue';
import M3Player from './M3Player.vue';
import ViewerStrip from './ViewerStrip.vue';
import { lockScroll, unlockScroll } from '../lib/scrollLock';
import { animate, reducedMotion, spring, springAt, type SpringName } from '../lib/motion';
import { boxOf, contain, cover, findTile, flightFrames, tileRadius, type Box } from '../lib/viewerFlight';
import { darkRoles } from '../lib/editorTheme';
import { rubberBand, swipeAxis, swipeDecision } from '../lib/swipe';
import { useViewerGroups } from '../lib/useViewerGroups';
import { viewerStrip } from '../lib/viewerStrip';
import { groupOf, type GroupAt, type ViewerGroup, type ViewerPeek } from '../lib/viewerGroups';
import { createPreloader } from '../lib/preload';
import { kitApp } from '../lib/kitConfig';
import { kt } from '../lib/kitText';
import { useSideBySide, useViewport } from '../lib/sideBySide';
import { foldVars } from '../lib/fold';

export interface ViewerItem {
    /** image, a video the browser plays (mp4, webm), or an HLS playlist (.m3u8, with an app's player) */
    kind: 'image' | 'video' | 'hls';
    src: string;
    /** shown while a video loads, and as the picture's low-resolution version while it loads */
    poster?: string;
    title?: string;
    /** Names the media the same for every account (Stash's Sync: its player gets it through
     *  `playerProps`); the address by default */
    syncKey?: string;
    /** The picture's size when known: its box is sized before it loads */
    width?: number;
    height?: number;
}

/** An app sharing what its viewer shows with other screens (Stash's Sync): `state` keeps one value in
 *  step (`get` what this screen shows, undefined when nothing; `set` what the driver's shows), called
 *  once per key while the viewer sets up; `mirroring` is true while this screen follows another. */
export interface ViewerSync {
    state<T>(key: string, get: () => T | undefined, set: (v: T | undefined) => void): void;
    mirroring: () => boolean;
}

const index = defineModel<number | null>('index', { required: true });
const props = withDefaults(
    defineProps<{
        items: ViewerItem[];
        progress?: boolean;
        tapZones?: boolean;
        countLabel?: string;
        /** another page follows the last item (pages mode): its name on the slide ("Page 4") */
        pageNext?: string | null;
        /** a page comes before the first item */
        pagePrev?: string | null;
        /** Posts of several pictures (Reddit galleries): the post holding an item. With it, dots show the
         *  place in the post, its edge hints at the next post first, and the keys up / down go from post to post */
        groupAt?: GroupAt;
        /** The post an item belongs to, as the edge hint names it */
        peekAt?: (index: number) => ViewerPeek | null;
        /** The video player: the kit's M3Player, or the app's own wrapping it (same props, events and
         *  methods: Stash's adds HLS and Sync) */
        player?: Component;
        /** More props for the player, per item (Stash: its `sync-key`) */
        playerProps?: (item: ViewerItem) => Record<string, unknown>;
        /** Sharing the viewer's state with other screens (Stash's Sync) */
        sync?: ViewerSync | null;
    }>(),
    {
        progress: false,
        tapZones: false,
        countLabel: '',
        pageNext: null,
        pagePrev: null,
        groupAt: undefined,
        peekAt: undefined,
        player: () => M3Player,
        playerProps: undefined,
        sync: null,
    }
);
const syncState = <T>(key: string, get: () => T | undefined, set: (v: T | undefined) => void) =>
    props.sync?.state(key, get, set);
const emit = defineEmits<{ more: []; page: [d: 1 | -1] }>();
const slots = useSlots();

const el = ref<HTMLDialogElement>();
const stage = ref<HTMLElement>();
const track = ref<HTMLElement>();
const videoPlayer = ref<InstanceType<typeof M3Player> | null>(null);
const hasEnd = computed(() => Boolean(slots.end));
const total = computed(() => props.items.length + (hasEnd.value ? 1 : 0));
/** The item flying back into its tile: still drawn while the viewer closes */
const closingAt = ref<number | null>(null);
/** The item drawn: the open one, or the one closing */
const shown = computed(() => scrubAt.value ?? index.value ?? closingAt.value);
/** The item the strip is passing under the finger: only its thumbnail shows until the finger lets go */
const scrubAt = ref<number | null>(null);
const item = computed(() => (shown.value === null ? null : (props.items[shown.value] ?? null)));
const atEnd = computed(() => hasEnd.value && index.value === props.items.length);
/** Can it go one way: to an item, or to the next / previous page */
const canGo = (d: 1 | -1) => {
    const i = index.value;
    if (i === null) return false;
    if (d > 0) return i < total.value - 1 || Boolean(props.pageNext);
    return i > 0 || Boolean(props.pagePrev);
};
/** The page slide drawn beside the current item, at the end of the list (1) or its start (-1) */
const turnSides = computed(() => {
    const i = index.value;
    if (i === null) return [];
    const out: (1 | -1)[] = [];
    if ((props.pagePrev || turning.value === -1) && i === 0) out.push(-1);
    if ((props.pageNext || turning.value === 1) && i === total.value - 1) out.push(1);
    return out;
});
/** The items drawn: this one and its neighbours (kept by index, so a slide keeps its element) */
const slides = computed(() => {
    const i = shown.value;
    if (i === null) return [];
    return [i - 1, i, i + 1].filter((n) => n >= 0 && n < total.value);
});
const GAP = 16;
// Posts of several pictures: the dots, the edge hint (this device's only) and up / down (lib/viewerGroups.ts)
const {
    on: grouped,
    hint: groupHint,
    pull: groupPull,
    side: hintSide,
    position: groupPos,
    peek: hintPeek,
    decide,
    showHint,
    setPull,
    keepHint,
    letGoHint,
} = useViewerGroups(index, () => ({
    groupAt: props.groupAt,
    peekAt: props.peekAt,
    total: props.items.length,
}));
// The dots follow the finger (`dotsDrag`, in pictures) and head for the next picture as soon as a move
// starts (`dotsShift`), not once it lands; they're redrawn for each post (`dotsKey`)
const dotsDrag = ref<number | null>(null);
const dotsShift = ref(0);
watch(index, () => (dotsShift.value = 0));
const dotsKey = computed(() => (groupPos.value ? (index.value ?? 0) - groupPos.value.at : 0));
/** What the `overlay` slot gets of a post of several pictures: where you are (the dots follow the
 *  finger: `drag`, in pictures; `at` heads for the next picture as soon as a move starts), and the
 *  edge hint (its side, the post it names, shown, the drag towards it 0 to 1) */
const group = computed(() => ({
    on: grouped.value,
    position: groupPos.value && !atEnd.value && !turning.value ? groupPos.value : null,
    at: groupPos.value ? groupPos.value.at + dotsShift.value : 0,
    key: dotsKey.value,
    /** the strip is off: the app shows dots, with an arrow at an end another post follows */
    dots: dotsFor(shown.value ?? 0),
    before: before.value !== null,
    after: after.value !== null,
    drag: dotsDrag.value,
    hint: { dir: hintSide.value, peek: hintPeek.value, show: groupHint.value !== null, pull: groupPull.value },
}));

// ---- Pictures: loaded or not, and their shape ----

const loaded = reactive(new Set<string>());
const ratios = reactive(new Map<string, number>());
function ratioOf(it: ViewerItem): number | null {
    if (it.width && it.height) return it.width / it.height;
    return ratios.get(it.src) ?? (it.poster ? (ratios.get(it.poster) ?? null) : null);
}
/** Full pictures that have faded in: what stood under them can go */
const settled = reactive(new Set<string>());
/** What loaded while a thumbnail was still flying: it waits for it to land */
let landing: (() => void)[] = [];
function whenLanded(run: () => void) {
    if (flying.value && index.value !== null) landing.push(run);
    else run();
}
/** The shape of an item turns out to be another (a square thumbnail, no size known): its box opens to it
 *  from what showed, about the same middle, rather than jump there */
function shape(key: string, ratio: number, box: HTMLElement | null) {
    if (!Number.isFinite(ratio) || !ratio || ratios.has(key)) return;
    const was = box?.classList.contains('sized') ? box.getBoundingClientRect() : null;
    ratios.set(key, ratio);
    if (!box || !was?.width || reducedMotion()) return;
    void nextTick(() => {
        const to = box.getBoundingClientRect();
        if (!to.width || (Math.abs(to.width - was.width) < 2 && Math.abs(to.height - was.height) < 2)) return;
        const k = Math.max(was.width / to.width, was.height / to.height);
        const x = Math.max(0, (to.width - was.width / k) / 2);
        const y = Math.max(0, (to.height - was.height / k) / 2);
        const dy = was.top + was.height / 2 - to.top - to.height / 2;
        animate(
            box,
            [
                { transform: `translate(0, ${dy}px) scale(${k})`, clipPath: `inset(${y}px ${x}px)` },
                { transform: 'none', clipPath: 'inset(0px 0px)' },
            ],
            'defaultEffects',
            { fill: 'none' }
        );
    });
}
function measured(key: string, e: Event) {
    const im = e.target as HTMLImageElement;
    whenLanded(() => shape(key, im.naturalWidth / im.naturalHeight, im.closest<HTMLElement>('.box')));
}
/** The full picture is there: it fades in over the small one */
function arrived(src: string, e: Event) {
    measured(src, e);
    whenLanded(() => {
        loaded.add(src);
        setTimeout(() => settled.add(src), 260);
    });
}
function boxStyle(it: ViewerItem) {
    const r = ratioOf(it);
    return r ? { '--r': String(r) } : {};
}

// ---- Open, close ----

let locked = false;
// Also when mounted already open (a reload or Sync landing on ?p= or ?post=)
onMounted(() => index.value !== null && openOrClose(index.value, null));
watch(index, (i, was) => openOrClose(i, was));
function openOrClose(i: number | null, was: number | null | undefined) {
    const d = el.value;
    if (!d) return;
    // Opened again while closing: the close ends at once
    if (i !== null && closingAt.value !== null) finishClose();
    if (i !== null && !d.open) {
        d.showModal();
        if (!locked) lockScroll(true);
        locked = true;
        void flyIn(i);
    }
    if (i === null && closingAt.value === null) {
        if (turning.value) endTurn(false);
        menuOpen.value = false;
        const fs = fullscreen.value;
        if (fs) void leaveFullscreen();
        if (d.open && typeof was === 'number' && was < props.items.length) flyOut(was, fs);
        else finishClose();
    }
    if (i !== was) resetZoom(false);
    if (i !== null && was == null) {
        chrome.value = true;
        detailsOpen.value = layout.value === 'side' && sideWanted.value && !props.sync?.mirroring();
    }
    if (i !== null && i >= props.items.length - 3) emit('more');
}
// ---- Flying from the tile and back (lib/viewerFlight.ts) ----

const veil = ref<HTMLElement>();
const barEl = ref<HTMLElement>();
/** The dialog's own background and backdrop are see-through: the veil fades instead */
const flying = ref(false);
/** The current picture hidden: the tile's thumbnail flies in its place */
const hideCur = ref(false);
let flight: {
    anims: Animation[];
    clone: HTMLElement | null;
    wrap: HTMLElement | null;
    tile: HTMLImageElement | null;
    /** Opening: what it needs to turn back midway */
    way?: { index: number; to: Box; ratio: number };
} | null = null;
/** Where a flight stands: how far along (0 the tile, 1 landed), the veil's opacity, the controls' */
type Midway = { p: number; veil: number; controls: number };
/** Closed before it landed: where the opening flight is now */
function midFlight(): Midway | null {
    const t = flight?.anims[0]?.currentTime;
    if (!flight?.way || !veil.value || typeof t !== 'number') return null;
    const { duration } = spring('flight');
    return {
        p: t >= duration ? 1 : springAt('flight', t),
        veil: Number(getComputedStyle(veil.value).opacity),
        controls: Math.min(1, Math.max(0, (t / duration - 0.4) / 0.6)),
    };
}
function stopFlight() {
    const f = flight;
    flight = null;
    if (!f) return;
    for (const a of f.anims) a.cancel();
    (f.wrap ?? f.clone)?.remove();
    if (f.tile) f.tile.style.visibility = '';
}
/** The page's fixed bottom bar (the phone's, AppShell) hides the grid behind it; the flight starts
    clipped above it (px from the bottom), so the thumbnail slips behind the bar like the real tile. */
function barClip(): number {
    const bar = document.querySelector<HTMLElement>('nav.bar');
    if (!bar) return 0;
    const r = bar.getBoundingClientRect();
    return r.height ? Math.max(0, window.innerHeight - r.top) : 0;
}
/** All that isn't a picture: the bars, the arrows, the details */
function controls(): Element[] {
    const inBody = [...(body.value?.children ?? [])].filter((e) => e !== stage.value);
    const inStage = [...(stage.value?.children ?? [])].filter((e) => e !== track.value);
    return [barEl.value, ...inBody, ...inStage].filter((e) => e != null);
}
const curBox = () => stage.value?.querySelector<HTMLElement>('.slide.cur .box') ?? null;
/** The progress of the flight's spring at even moments (sampled: the clip and the picture move together) */
function flightProgress(): number[] {
    const { duration } = spring('flight');
    const n = 24;
    return Array.from({ length: n + 1 }, (_, k) => (k === n ? 1 : springAt('flight', (duration * k) / n)));
}
/** The thumbnail flies from the tile to `to` (opening) or back; the veil, the bar and the body fade with it. */
function fly(
    tile: HTMLImageElement,
    to: Box,
    ratio: number,
    opening: boolean,
    from: Midway = { p: 1, veil: 1, controls: 1 }
): Promise<unknown> {
    const d = el.value!;
    const t = boxOf(tile.getBoundingClientRect());
    const clone = document.createElement('div');
    clone.className = 'v-flight';
    Object.assign(clone.style, {
        position: 'fixed',
        left: `${to.x}px`,
        top: `${to.y}px`,
        width: `${to.w}px`,
        height: `${to.h}px`,
        transformOrigin: '0 0',
        // Over the pictures, under the controls: they fade over it, it never rides over them
        zIndex: '0',
        pointerEvents: 'none',
        willChange: 'transform, clip-path',
    });
    // The thumbnail, and the full picture when it is there: over it going back (it stays as sharp as it
    // was). A thumbnail cropped to another shape (square) keeps the part of the picture it holds, the way
    // the tile showed it and the viewer shows it on landing, never stretched or enlarged
    const now = item.value;
    const cropped = Math.abs(tile.naturalWidth / tile.naturalHeight / ratio - 1) > 0.03;
    const srcs = [tile.currentSrc || tile.src];
    if (now?.kind === 'image' && loaded.has(now.src)) {
        if (opening) srcs.unshift(now.src);
        else srcs.push(now.src);
    }
    for (const src of srcs) {
        const img = document.createElement('img');
        img.alt = '';
        img.src = src;
        Object.assign(img.style, {
            position: 'absolute',
            inset: '0',
            width: '100%',
            height: '100%',
            maxWidth: 'none',
            objectFit: cropped && src !== now?.src ? 'contain' : 'cover',
        });
        img.style.setProperty('dynamic-range-limit', 'standard');
        clone.append(img);
    }
    const progress = opening ? flightProgress() : flightProgress().map((p) => from.p * (1 - p));
    const frames = flightFrames(t, cover(t, ratio), to, progress, tileRadius(tile));
    const { duration, easing } = spring('flight');
    const opts: KeyframeAnimationOptions = { duration, easing: 'linear', fill: 'both' };
    const fade = opening ? [{ opacity: 0 }, { opacity: 1 }] : [{ opacity: from.veil }, { opacity: 0 }];
    // The stage fades in step with the picture. The controls never mix with the page's own (its bar, its
    // buttons): they come once the page is dark, and are gone before it shows again
    const veilOpts = { duration, easing };
    // (to and from its own opacity: hidden bars stay hidden)
    const late = (e: Element) => {
        const opacity = Number(getComputedStyle(e).opacity);
        return opening
            ? [{ opacity: 0 }, { opacity: 0, offset: 0.4 }, { opacity }]
            : [{ opacity: opacity * from.controls }, { opacity: 0 }];
    };
    const lateOpts = { duration: opening ? duration : 60, easing: 'linear' };
    // A fixed layer at the viewport's origin, clipped at the bar's top edge. The clone turns absolute
    // inside it: its pixel box is unchanged (the layer sits at 0, 0) and it is reliably clipped.
    const clip = barClip();
    let wrap: HTMLElement | null = null;
    if (clip) {
        wrap = document.createElement('div');
        Object.assign(wrap.style, {
            position: 'fixed',
            inset: '0',
            zIndex: '0',
            pointerEvents: 'none',
        });
        clone.style.position = 'absolute';
        clone.style.zIndex = '0';
        wrap.append(clone);
    }
    d.append(wrap ?? clone);
    tile.style.visibility = 'hidden';
    const anims = [clone.animate(frames, opts)];
    if (veil.value) anims.push(veil.value.animate(fade, { ...veilOpts, fill: 'both' }));
    if (wrap && clip) {
        // The page's bar gives way as the picture grows: its edge moves with the picture's, so it never cuts it
        const cut = progress.map((p) => ({
            clipPath: `inset(0px 0px ${clip * (1 - p)}px 0px)`,
        }));
        anims.push(wrap.animate(cut, opts));
    }
    for (const e of controls()) anims.push(e.animate(late(e), { ...lateOpts, fill: 'both' }));
    flight = { anims, clone, wrap, tile };
    return Promise.all(anims.map((a) => a.finished));
}
/** No tile to fly from or to (or reduced motion): the whole viewer fades */
function fadeViewer(opening: boolean): Promise<unknown> {
    const d = el.value!;
    const a = d.animate(opening ? [{ opacity: 0 }, { opacity: 1 }] : [{ opacity: 1 }, { opacity: 0 }], {
        duration: opening ? 200 : 180,
        easing: opening ? 'cubic-bezier(0.05, 0.7, 0.1, 1)' : 'cubic-bezier(0.2, 0, 0, 1)',
        fill: 'both',
    });
    flight = { anims: [a], clone: null, wrap: null, tile: null };
    return a.finished;
}
async function flyIn(i: number) {
    const d = el.value!;
    const it = props.items[i];
    const tile = reducedMotion() ? null : findTile(it?.poster, d);
    // Reduced motion, or no tile on screen (an address landing here): the whole viewer fades in. Not a
    // CSS animation on the dialog: it would start again when `flying` comes off and blink the viewer.
    if (!tile || !it) {
        flying.value = true;
        await fadeViewer(true).catch(() => undefined);
        if (flight?.clone === null) stopFlight();
        flying.value = false;
        for (const run of landing.splice(0)) run();
        return;
    }
    flying.value = true;
    hideCur.value = true;
    // The tile's own shape, until the full picture says better: the box is where the thumbnail lands
    if (!ratioOf(it)) ratios.set(it.poster!, tile.naturalWidth / tile.naturalHeight);
    await nextTick();
    const box = curBox();
    if (!box || index.value !== i) {
        flying.value = false;
        hideCur.value = false;
        return;
    }
    const ratio = ratioOf(it) ?? tile.naturalWidth / tile.naturalHeight;
    const to = contain(boxOf(box.getBoundingClientRect()), ratio);
    const done = fly(tile, to, ratio, true);
    const mine = flight;
    if (mine) mine.way = { index: i, to, ratio };
    try {
        await done;
    } catch {
        return;
    }
    if (flight !== mine) return;
    // Landed: the picture shows under the thumbnail, which fades away
    hideCur.value = false;
    flying.value = false;
    for (const run of landing.splice(0)) run();
    await nextTick();
    const clone = mine?.clone;
    if (!clone || flight !== mine) return;
    for (const a of mine!.anims.slice(1)) a.cancel();
    const out = clone.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 120, easing: 'linear', fill: 'both' });
    mine!.anims.push(out);
    out.finished.then(() => flight === mine && stopFlight()).catch(() => undefined);
}
function flyOut(was: number, fs: boolean) {
    const d = el.value!;
    closingAt.value = was;
    scrubAt.value = null;
    videoPlayer.value?.pause();
    const back =
        flying.value && flight?.way?.index === was ? { ...flight.way, tile: flight.tile, at: midFlight() } : null;
    stopFlight();
    landing = [];
    flying.value = true;
    const it = props.items[was];
    const box = curBox();
    // Let go of while pulled down: the page shows through already, it goes on from there
    const at: Midway = { p: 1, veil: pulled.value === null ? 1 : veilAt(pulled.value), controls: 1 };
    const tile = !reducedMotion() && !fs && zoom.s === 1 && box && it ? findTile(it.poster, d, true) : null;
    let done: Promise<unknown>;
    if (back?.tile?.isConnected && back.at) {
        // Not landed yet: it turns around where it is
        hideCur.value = true;
        done = fly(back.tile, back.to, back.ratio, false, back.at);
    } else if (tile && box && it) {
        const ratio = ratioOf(it) ?? tile.naturalWidth / tile.naturalHeight;
        // From where it shows now (a pull down moved it), the low or full picture both fill it
        const from = contain(boxOf(box.getBoundingClientRect()), ratio);
        hideCur.value = true;
        done = fly(tile, from, ratio, false, at);
        pullTo(null);
    } else done = fadeViewer(false);
    const mine = flight;
    done.then(
        () => flight === mine && finishClose(),
        () => undefined
    );
}
function finishClose() {
    stopFlight();
    closingAt.value = null;
    flying.value = false;
    hideCur.value = false;
    pullTo(null);
    setTrack(0);
    const d = el.value;
    if (d?.open) d.close();
    if (locked) unlockScroll(true);
    locked = false;
}
// Fetched ahead: the next two items and the one before (nearest first), so a swipe lands on a
// picture already there. A picture's own address, a video's poster only. The neighbours are drawn
// beside it already; this reaches one further and starts them at low priority. Closed: dropped.
const ahead = createPreloader();
const warmOf = (it: ViewerItem | undefined) => (!it ? null : it.kind === 'image' ? it.src : (it.poster ?? null));
watch(
    [index, () => props.items],
    ([i, items]) => {
        if (i === null) return ahead.clear();
        ahead.want([1, 2, -1].map((d) => warmOf(items[i + d])));
    },
    { immediate: true }
);

onBeforeUnmount(() => {
    stopFlight();
    if (locked) unlockScroll(true);
    ahead.clear();
    document.removeEventListener('fullscreenchange', onFsChange);
});

// A video: the player of the current item (one at a time; it loads and plays itself, an app's player
// shares it too). One source object per address: a new title doesn't reload it.
const sources = new Map<string, { kind: 'video' | 'hls'; src: string }>();
function sourceOf(it: ViewerItem) {
    let s = sources.get(it.src);
    if (!s) sources.set(it.src, (s = { kind: it.kind === 'hls' ? 'hls' : 'video', src: it.src }));
    return s;
}
const setPlayer = (n: number) => (r: unknown) => {
    if (n === index.value) videoPlayer.value = (r as InstanceType<typeof M3Player> | null) ?? null;
};
/** The video's own shape once known: its box fits it, so the controls sit on the picture */
function videoSize(it: ViewerItem, w: number, h: number) {
    if (!it.width) whenLanded(() => shape(it.src, w / h, it === item.value ? curBox() : null));
}
// Full screen: the bars show and hide with the player's controls
let playerChrome = true;
function onPlayerChrome(v: boolean) {
    playerChrome = v;
    clearTimeout(chromeTimer);
    if (props.sync?.mirroring()) return;
    if (fullscreen.value) chrome.value = v;
    else if (item.value?.kind !== 'image') {
        if (v) chrome.value = true;
        else hideChrome();
    }
}
// A video starts by itself and its player hides its controls at once. What floats over
// the picture stays long enough to be seen and used, and never goes from under the mouse or the focus.
const CHROME_MS = 2500;
let chromeTimer: ReturnType<typeof setTimeout> | undefined;
let shownAt = 0;
function hideChrome() {
    const left = CHROME_MS - (performance.now() - shownAt);
    const used = el.value?.querySelector(':is(.floor, .bar):is(:hover, :has(:focus-visible))');
    if (left <= 0 && !used) return void (chrome.value = false);
    chromeTimer = setTimeout(
        () => {
            // Shown again, or the details opened meanwhile
            if (!playerChrome && !detailsOver()) hideChrome();
        },
        Math.max(left, 500)
    );
}
onBeforeUnmount(() => clearTimeout(chromeTimer));

const close = () => (index.value = null);

// An item changed from outside (a shared screen's driver, Back): it slides in all the same
let selfMove = false;
watch(index, async (i, was) => {
    clearTimeout(chromeTimer);
    shownAt = performance.now();
    const mine = selfMove;
    selfMove = false;
    // The new page is in: its first (or last) item replaces the page slide
    if (turning.value && i !== null) return endTurn(true);
    // From the strip, further than next door: the new one fades in
    if (!mine && i !== null && typeof was === 'number' && Math.abs(i - was) > 1) {
        await nextTick();
        track.value
            ?.querySelector('.slide.cur')
            ?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 180, easing: 'linear' });
        return;
    }
    if (mine || i === null || was === null || was === undefined || Math.abs(i - was) !== 1 || reducedMotion()) return;
    await nextTick();
    const t = track.value;
    if (t)
        animate(
            t,
            [{ transform: `translate3d(${(i - was) * width()}px, 0, 0)` }, { transform: 'translate3d(0, 0, 0)' }],
            'defaultSpatial',
            { fill: 'none' }
        );
});

// ---- Moving between items ----

// Turning the page: the track stays on the page slide (`held`) until the list shows the new page
const turning = ref<0 | 1 | -1>(0);
// The page's name as it was when the turn started (the list may rename its neighbours meanwhile)
const turnLabel = ref('');
let held: Animation | null = null;
function endTurn(fade: boolean) {
    turning.value = 0;
    held?.cancel();
    held = null;
    setTrack(0);
    if (!fade) return;
    void nextTick(() =>
        track.value
            ?.querySelector('.slide.cur')
            ?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, easing: 'linear' })
    );
}
// The new page's items arriving with the index already on the item to show (the previous page's
// last one, or a page of one item): nothing else changes, so they say the page is there
watch(
    () => props.items,
    (items) => turning.value && index.value === (turning.value > 0 ? 0 : items.length - 1) && endTurn(true)
);

let moving: Animation | null = null;
/** The step under way (`go`): where it lands */
let step: { a: Animation; n: number; d: number } | null = null;
/** The track caught mid-slide, by a finger or a next step: what it was going to is the current one at once,
 *  and it stays where it shows. Its place then (px from rest) */
function catchTrack(): number {
    if (!moving || !track.value) return 0;
    let x = new DOMMatrixReadOnly(getComputedStyle(track.value).transform).m41;
    const s = step;
    step = null;
    if (s && s.a === moving) {
        x += s.d * width();
        selfMove = true;
        index.value = s.n;
    } else if (s === null && moving.effect?.getTiming().fill === 'forwards') {
        // Going up or down to another post: let it end
        moving.finish();
        return 0;
    }
    const m = moving;
    moving = null;
    m.cancel();
    setTrack(x);
    return x;
}
const width = () => (stage.value?.clientWidth ?? window.innerWidth) + GAP;
function setTrack(x: number, y = 0, k = 1) {
    if (track.value) track.value.style.transform = trackAt(x, y, k);
}
const trackAt = (x: number, y: number, k: number) =>
    x || y || k !== 1 ? `translate3d(${x}px, ${y}px, 0) scale(${k})` : '';
/** Pulled down: how far (px), null when it isn't. The picture follows the finger, a little smaller, and
 *  the page shows through under it: letting go drops it back into its tile */
const pulled = ref<number | null>(null);
const veilAt = (y: number) => Math.max(0.2, 1 - y / 420);
const pullScale = (y: number) => Math.max(0.7, 1 - y / 1400);
let pulledTile: HTMLElement | null = null;
function pullTo(y: number | null) {
    if (y !== null && pulled.value === null) {
        // Its place in the page is empty while the finger holds it
        pulledTile = el.value ? findTile(item.value?.poster, el.value) : null;
        if (pulledTile) pulledTile.style.visibility = 'hidden';
    }
    if (y === null && pulledTile) {
        // (a flight back keeps it hidden until it lands)
        if (flight?.tile !== pulledTile) pulledTile.style.visibility = '';
        pulledTile = null;
    }
    pulled.value = y;
    if (veil.value) veil.value.style.opacity = y === null ? '' : String(veilAt(y));
}
/** Slides to the next (1) or previous (-1) item from where the track is (`from`, px). */
async function go(d: number, from = 0) {
    if (moving) {
        from = catchTrack();
        // (the page answers the index with its next update, not at once)
        await nextTick();
    }
    if (index.value === null || turning.value) return;
    // At a gallery's edge the first step only hints at the next (previous) post
    if (grouped.value && Math.abs(d) === 1) {
        const s = decide(d > 0 ? 1 : -1, 'x');
        if (s.kind === 'hint') return void (showHint(s.dir), settle(from));
    }
    const n = index.value + d;
    if (n < 0 || n >= total.value) {
        if (!canGo(d > 0 ? 1 : -1)) return;
        return turnPage(d > 0 ? 1 : -1, from);
    }
    videoPlayer.value?.pause();
    selfMove = true;
    const g = groupPos.value;
    if (g && Math.abs(d) === 1 && g.at + d >= 0 && g.at + d < g.count) dotsShift.value = d;
    const t = track.value;
    if (!t || reducedMotion()) {
        setTrack(0);
        index.value = n;
        await nextTick();
        // Reduced motion: the new one fades in where it is
        const cur = track.value?.querySelector('.slide.cur');
        cur?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 180, easing: 'linear' });
        return;
    }
    const a = animate(
        t,
        [{ transform: `translate3d(${from}px, 0, 0)` }, { transform: `translate3d(${-d * width()}px, 0, 0)` }],
        'defaultSpatial',
        { fill: 'forwards' }
    );
    moving = a;
    step = { a, n, d };
    try {
        await a.finished;
    } catch {
        return;
    }
    if (moving !== a) return;
    moving = step = null;
    // The neighbour becomes the current one in the same frame as the track goes back: no flash
    selfMove = true;
    index.value = n;
    await nextTick();
    a.cancel();
    // (another step or a finger may have begun meanwhile, from here)
    if (!moving && !drag) setTrack(0);
}
/** Whatever moves the track is over, at once */
function restTrack() {
    if (!moving) return;
    catchTrack();
    setTrack(0);
}
/** Past the end of the page: slides to the page slide and asks for that page. */
async function turnPage(d: 1 | -1, from = 0) {
    restTrack();
    videoPlayer.value?.pause();
    turnLabel.value = (d > 0 ? props.pageNext : props.pagePrev) ?? '';
    turning.value = d;
    const t = track.value;
    if (t && !reducedMotion()) {
        const a = animate(
            t,
            [{ transform: `translate3d(${from}px, 0, 0)` }, { transform: `translate3d(${-d * width()}px, 0, 0)` }],
            'defaultSpatial',
            { fill: 'forwards' }
        );
        held = a;
        try {
            await a.finished;
        } catch {
            return;
        }
        // The list may have answered already (the page was kept)
        if (held !== a) return;
    } else setTrack(0);
    emit('page', d);
}
/** The keys up (-1) or down (1) to another post (`groupAt`): the picture leaves that way and the post's first
 *  one comes in from the other side. False when there is no post that way. */
function jumpPost(dir: 1 | -1): boolean {
    const s = decide(dir, 'y');
    if (s.kind !== 'move' || index.value === null || turning.value) return false;
    void (async () => {
        restTrack();
        videoPlayer.value?.pause();
        const t = track.value;
        const h = (stage.value?.clientHeight ?? window.innerHeight) * 0.3;
        if (!t || reducedMotion()) {
            setTrack(0);
            selfMove = true;
            index.value = s.to;
            await nextTick();
            track.value
                ?.querySelector('.slide.cur')
                ?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 180, easing: 'linear' });
            return;
        }
        const out = animate(
            t,
            [
                { transform: `translate3d(0, 0, 0)`, opacity: 1 },
                { transform: `translate3d(0, ${-dir * h}px, 0)`, opacity: 0 },
            ],
            'defaultEffects',
            { fill: 'forwards' }
        );
        moving = out;
        try {
            await out.finished;
        } catch {
            return;
        }
        if (moving !== out) return;
        selfMove = true;
        index.value = s.to;
        await nextTick();
        out.cancel();
        setTrack(0);
        moving = animate(
            t,
            [
                { transform: `translate3d(0, ${dir * h}px, 0)`, opacity: 0 },
                { transform: 'translate3d(0, 0, 0)', opacity: 1 },
            ],
            'defaultSpatial',
            { fill: 'none' }
        );
    })();
    return true;
}
function settle(fromX: number, fromY = 0) {
    const t = track.value;
    if (!t) return;
    const y = pulled.value;
    if (reducedMotion()) {
        pullTo(null);
        return setTrack(0);
    }
    const back = animate(
        t,
        [
            { transform: `translate3d(${fromX}px, ${fromY}px, 0) scale(${y === null ? 1 : pullScale(y)})` },
            { transform: 'translate3d(0, 0, 0) scale(1)' },
        ],
        y === null ? 'defaultSpatial' : 'flight',
        { fill: 'none' }
    );
    moving = back;
    setTrack(0);
    if (y === null || !veil.value) return;
    // Pulled down and let go too soon: the stage closes over the page again, then the bars come back
    const dark = animate(veil.value, [{ opacity: veilAt(y) }, { opacity: 1 }], 'flight', { fill: 'none' });
    dark.finished.then(
        () => pulled.value === y && pullTo(null),
        () => undefined
    );
}

function onKey(e: KeyboardEvent) {
    if ((e.target as HTMLElement | null)?.closest('input, textarea, [contenteditable]')) return;
    if (e.key === 'ArrowRight') go(1);
    else if (e.key === 'ArrowLeft') go(-1);
    // Posts of several pictures: Page Down / Up (and ↓ / ↑ on a picture: a video's are its volume) go from post to post
    else if (
        grouped.value &&
        (e.key === 'PageDown' ||
            e.key === 'PageUp' ||
            (item.value?.kind === 'image' && (e.key === 'ArrowDown' || e.key === 'ArrowUp')))
    )
        jumpPost(e.key === 'PageDown' || e.key === 'ArrowDown' ? 1 : -1);
    else if (e.key === 'i' && slots.details && !e.ctrlKey && !e.metaKey) toggleDetails();
    else if (e.key === 'f' && !e.ctrlKey && !e.metaKey) void toggleFullscreen();
    // A video: its keys (space, K, J, L, M, the digits…) when nothing else takes them
    else if (!(item.value && item.value.kind !== 'image' && videoPlayer.value?.handleKey(e))) return;
    e.preventDefault();
}

// ---- Full screen ----

const fullscreen = ref(false);
const chrome = ref(true);
let usingApi = false;
function onFsChange() {
    if (!document.fullscreenElement && usingApi) {
        usingApi = false;
        if (fullscreen.value) void setFullscreen(false);
    }
}
document.addEventListener('fullscreenchange', onFsChange);
/** Changes mode, the picture moving to its new place on a spring (FLIP) rather than jumping. */
const setFullscreen = (on: boolean) =>
    glideBox(() => {
        fullscreen.value = on;
        chrome.value = !on || (item.value?.kind !== 'image' && playerChrome);
        if (!on) resetZoom(false);
    });
/** Whatever `change` does to the room the picture has, it glides there. */
async function glideBox(change: () => void, name: SpringName = 'defaultSpatial') {
    const box = curBox();
    const before = box?.getBoundingClientRect();
    change();
    await nextTick();
    const after = box?.getBoundingClientRect();
    if (box && before && after && after.width && !reducedMotion()) {
        const s = before.width / after.width;
        const dx = before.left + before.width / 2 - (after.left + after.width / 2);
        const dy = before.top + before.height / 2 - (after.top + after.height / 2);
        animate(box, [{ transform: `translate(${dx}px, ${dy}px) scale(${s})` }, { transform: 'none' }], name, {
            fill: 'none',
        });
    }
}
async function enterFullscreen() {
    menuOpen.value = false;
    await setFullscreen(true);
    const d = el.value;
    if (d?.requestFullscreen && document.fullscreenEnabled && !document.fullscreenElement) {
        try {
            await d.requestFullscreen({ navigationUI: 'hide' });
            usingApi = true;
        } catch {
            // Refused (iOS, a frame without the permission): the bars are hidden all the same
        }
    }
}
async function leaveFullscreen() {
    if (document.fullscreenElement) {
        usingApi = false;
        await document.exitFullscreen().catch(() => undefined);
    }
    await setFullscreen(false);
}
const toggleFullscreen = () => (fullscreen.value ? leaveFullscreen() : enterFullscreen());
// Escape, and Back on Android: closes the menu, then full screen, then the details over the picture, then the viewer
function onCancel(e: Event) {
    if (menuOpen.value) {
        e.preventDefault();
        menuOpen.value = false;
    } else if (fullscreen.value) {
        e.preventDefault();
        void leaveFullscreen();
    } else if (detailsOver()) {
        e.preventDefault();
        void showDetails(false);
    } else {
        // Closed by the viewer itself, so it can fly back into its tile
        e.preventDefault();
        close();
    }
}

// ---- Zoom (full screen): double tap 2×, pinch, drag to pan ----

const zoom = reactive({ s: 1, x: 0, y: 0 });
const zoomStyle = computed(() =>
    zoom.s === 1 && !zoom.x && !zoom.y ? {} : { transform: `translate(${zoom.x}px, ${zoom.y}px) scale(${zoom.s})` }
);
/** How far a zoomed picture may go along one side: `size` its length there, `room` the screen's, `rest` its
 *  middle at rest from the screen's. Its edges never come inside the screen once it fills it */
function reach(at: number, size: number, room: number, rest: number): number {
    const m = Math.max(0, (size - room) / 2);
    return Math.min(Math.max(m, rest - m), Math.max(Math.min(-m, rest + m), rest + at)) - rest;
}
function clampZoom() {
    const st = stage.value?.getBoundingClientRect();
    const b = curBox();
    if (!st || !b) return;
    zoom.s = Math.min(5, Math.max(1, zoom.s));
    const m = boxMid();
    zoom.x = reach(zoom.x, zoom.s * b.offsetWidth, st.width, m.x - st.left - st.width / 2);
    zoom.y = reach(zoom.y, zoom.s * b.offsetHeight, st.height, m.y - st.top - st.height / 2);
}
/** A double tap fills the screen with the picture (at least 2×, at most 3.5×) */
function fillZoom(): number {
    const st = stage.value;
    const b = curBox();
    if (!st || !b?.offsetWidth) return 2;
    const f = Math.max(st.clientWidth / b.offsetWidth, st.clientHeight / b.offsetHeight);
    return Math.min(3.5, Math.max(2, f));
}
/** The middle of the picture's place, which the zoom grows from */
function boxMid() {
    const r = (curBox() ?? stage.value!).getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}
const zoomAnimating = ref(false);
function zoomTo(s: number, px: number, py: number) {
    const st = stage.value;
    if (!st) return;
    const m = boxMid();
    // Keeps the point tapped under the finger
    const cx = px - m.x;
    const cy = py - m.y;
    const k = s / zoom.s;
    zoomAnimating.value = !reducedMotion();
    zoom.x = cx - (cx - zoom.x) * k;
    zoom.y = cy - (cy - zoom.y) * k;
    zoom.s = s;
    clampZoom();
    setTimeout(() => (zoomAnimating.value = false), 320);
}
function resetZoom(anim = true) {
    zoomAnimating.value = anim && !reducedMotion() && zoom.s !== 1;
    Object.assign(zoom, { s: 1, x: 0, y: 0 });
    setTimeout(() => (zoomAnimating.value = false), 320);
}

// ---- Sharing (Stash's Sync): what the driver's viewer shows, the follower's shows ----

const open = () => index.value !== null;
syncState<boolean>(
    'viewer.full',
    () => (open() ? fullscreen.value : undefined),
    (v) => {
        if (v === true && !fullscreen.value) void setFullscreen(true);
        else if (v !== true && fullscreen.value) void leaveFullscreen();
    }
);
syncState<boolean>(
    'viewer.chrome',
    () => (open() && fullscreen.value ? chrome.value : undefined),
    (v) => {
        if (v !== undefined) chrome.value = v;
    }
);
// The zoom as parts of the stage (screens differ in size)
syncState<{ s: number; x: number; y: number }>(
    'viewer.zoom',
    () => {
        const st = stage.value;
        if (!open() || zoom.s === 1 || !st) return undefined;
        return {
            s: Math.round(zoom.s * 100) / 100,
            x: Math.round((zoom.x / st.clientWidth) * 1000) / 1000,
            y: Math.round((zoom.y / st.clientHeight) * 1000) / 1000,
        };
    },
    (v) => {
        const st = stage.value;
        if (!v || !st) return void (zoom.s !== 1 && resetZoom());
        zoomAnimating.value = !reducedMotion();
        Object.assign(zoom, { s: v.s, x: v.x * st.clientWidth, y: v.y * st.clientHeight });
        clampZoom();
        setTimeout(() => (zoomAnimating.value = false), 320);
    }
);

// ---- Split between the picture and the details ----

const sideOk = useSideBySide(1100);
const viewport = useViewport();
/** The details beside the picture, or over it */
const layout = computed<'side' | 'over'>(() => (sideOk.value ? 'side' : 'over'));
/** The fold the split sits on (upright beside, across stacked): the hinge decides, no handle */
const fold = computed(() => {
    const f = viewport.value.fold;
    return f && (f.dir === 'x') === (layout.value === 'side') ? f : null;
});
/** A wide screen: the actions in the top bar, the picture between the bars */
const wide = computed(() => viewport.value.w >= 900 && viewport.value.h >= 480 && !fold.value);
// The details' share of the width, beside the picture
const SPLIT = { min: 0.2, max: 0.6 };
const inRange = (v: unknown): v is number => typeof v === 'number' && v >= SPLIT.min && v <= SPLIT.max;
const splitKey = () => `${kitApp().id}.viewer.split.side`;
const openKey = () => `${kitApp().id}.viewer.details`;
function read(key: string): string | null {
    try {
        return localStorage.getItem(key);
    } catch {
        return null;
    }
}
function keep(key: string, v: string | null) {
    try {
        if (v === null) localStorage.removeItem(key);
        else localStorage.setItem(key, v);
    } catch {
        // kept for this visit only
    }
}
const savedSplit = Number(read(splitKey()));
const mySplit = ref<number | null>(inRange(savedSplit) ? savedSplit : null);
// Following: the driver's (null: the default), shown but never saved: yours comes back when the session ends
const theirSplit = ref<{ r: number | null } | null>(null);
const split = computed(() => (theirSplit.value ? theirSplit.value.r : mySplit.value));
const splitStyle = computed(() =>
    fold.value ? foldVars(fold.value) : split.value === null ? {} : { '--split': String(split.value) }
);
// ---- The details come and go ----

const detailsOpen = ref(false);
/** Beside the picture they open again with the viewer, if they were left open there */
const sideWanted = ref(read(openKey()) === '1');
/** In place; on a fold they always have their own side of the hinge */
const detailsOn = computed(() => Boolean(slots.details && item.value) && (detailsOpen.value || fold.value !== null));
/** Over the picture: the rest waits under them */
const detailsOver = () => detailsOn.value && layout.value === 'over' && !fold.value;
/** Out of the way, with nothing in it reachable, once its slide out is over */
const detailsAway = ref(true);
const sheetEl = ref<HTMLElement>();
let sliding: Animation | null = null;
/** Where the finger let go of the panel: its slide out starts there */
let pulledFrom: string | null = null;
/** `mine`: asked here, not by a shared screen's driver */
async function showDetails(on: boolean, mine = true) {
    if (!slots.details || detailsOpen.value === on) return;
    if (layout.value === 'side') {
        if (mine) {
            sideWanted.value = on;
            keep(openKey(), on ? '1' : null);
        }
        if (zoom.s > 1) resetZoom();
        if (on) chrome.value = true;
        // The strip and the next arrow glide to their new place with the picture
        const mid = (e: Element) => e.getBoundingClientRect().left + e.getBoundingClientRect().width / 2;
        const movers = [...(body.value?.querySelectorAll<HTMLElement>('.floor, .nav.next') ?? [])];
        const was = movers.map(mid);
        const glide = glideBox(() => (detailsOpen.value = on), 'slowEffects');
        await nextTick();
        if (!reducedMotion())
            movers.forEach((e, k) => {
                const dx = was[k]! - mid(e);
                if (dx)
                    animate(e, [{ transform: `translateX(${dx}px)` }, { transform: 'none' }], 'slowEffects', {
                        fill: 'none',
                    });
            });
        return glide;
    }
    detailsOpen.value = on;
    await nextTick();
    // The panel takes the keys, and hands them back to the viewer
    (on ? sheetEl.value : el.value)?.focus({ preventScroll: true });
}
const toggleDetails = () => void showDetails(!detailsOpen.value);
watch(
    detailsOn,
    async (on, was) => {
        const s = sheetEl.value;
        // Where a slide under way is, so turning back half-way starts from there
        const from = pulledFrom ?? (sliding && s ? getComputedStyle(s).translate : null);
        pulledFrom = null;
        sliding?.cancel();
        sliding = null;
        detailsAway.value = !on;
        // Closing the viewer, or opening it with the details beside: they fade with it
        if (!s || index.value === null || was === undefined || flying.value || reducedMotion()) return;
        const out = layout.value === 'side' ? 'calc(100% + 24px) 0px' : '100% 0px';
        detailsAway.value = false;
        await nextTick();
        const a = animate(
            s,
            on
                ? [{ translate: from ?? out }, { translate: '0px 0px' }]
                : [{ translate: from ?? '0px 0px' }, { translate: out }],
            'slowEffects',
            { fill: 'both' }
        );
        sliding = a;
        await a.finished.catch(() => undefined);
        if (sliding !== a) return;
        sliding = null;
        detailsAway.value = !on;
        await nextTick();
        a.cancel();
    },
    { immediate: true }
);

const body = ref<HTMLElement>();
function setSplit(r: number | null, save = true) {
    mySplit.value = r === null ? null : Math.round(Math.min(SPLIT.max, Math.max(SPLIT.min, r)) * 1000) / 1000;
    if (save) keep(splitKey(), mySplit.value === null ? null : String(mySplit.value));
}
let splitting: number | null = null;
// Where the finger caught the line, from the card's edge: the edge keeps that distance from the finger
let grab = 0;
function splitDown(e: PointerEvent) {
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    splitting = e.pointerId;
    grab = e.clientX - (sheetEl.value?.getBoundingClientRect().left ?? e.clientX);
    e.stopPropagation();
}
function splitMove(e: PointerEvent) {
    if (splitting !== e.pointerId) return;
    const r = body.value?.getBoundingClientRect();
    const d = sheetEl.value?.getBoundingClientRect();
    // The card's right edge stays put, its left one follows the finger
    if (r && d) setSplit((d.right - (e.clientX - grab)) / r.width, false);
}
function splitUp(e: PointerEvent) {
    if (splitting !== e.pointerId) return;
    splitting = null;
    setSplit(mySplit.value);
}
/** Where the details stand now (the default width: measured) */
function currentSplit(): number {
    const r = body.value?.getBoundingClientRect();
    const d = sheetEl.value?.getBoundingClientRect();
    return r && d ? d.width / r.width : 0.3;
}
function splitKey2(e: KeyboardEvent) {
    const d = { ArrowLeft: 1, ArrowRight: -1 }[e.key];
    if (d) {
        e.preventDefault();
        e.stopPropagation();
        setSplit((split.value ?? currentSplit()) + d * 0.04);
    } else if (e.key === 'Home') {
        e.preventDefault();
        setSplit(null);
    }
}
syncState<number | null>(
    'viewer.split',
    // The default (never dragged) goes too, as null: a follower then sees the default, not their own
    () => (open() && slots.details && layout.value === 'side' ? split.value : undefined),
    (v) => (theirSplit.value = v === null || inRange(v) ? { r: v } : null)
);
syncState<boolean>(
    'viewer.details',
    // Beside the picture only: a phone following a wide screen keeps its picture uncovered
    () => (open() && slots.details && layout.value === 'side' ? detailsOpen.value : undefined),
    (v) => v !== undefined && layout.value === 'side' && void showDetails(v, false)
);

// ---- The panel over the picture: a swipe to the right puts it away ----

let pull: { id: number; x: number; y: number; on: boolean; dx: number; t: number; v: number } | null = null;
function panelDown(e: PointerEvent) {
    if (e.pointerType === 'mouse' || !detailsOver() || pull) return;
    pull = { id: e.pointerId, x: e.clientX, y: e.clientY, on: false, dx: 0, t: e.timeStamp, v: 0 };
}
function panelMove(e: PointerEvent) {
    const p = pull;
    if (!p || p.id !== e.pointerId) return;
    const dx = e.clientX - p.x;
    if (!p.on) {
        if (Math.abs(e.clientY - p.y) > 10) return void (pull = null);
        if (dx < 10) return;
        p.on = true;
        p.x = e.clientX;
        sheetEl.value?.setPointerCapture(e.pointerId);
        return;
    }
    p.v = (dx - p.dx) / Math.max(1, e.timeStamp - p.t);
    p.t = e.timeStamp;
    p.dx = Math.max(0, dx);
    if (sheetEl.value) sheetEl.value.style.translate = `${p.dx}px 0px`;
}
function panelUp(e: PointerEvent) {
    const p = pull;
    const s = sheetEl.value;
    if (!p || p.id !== e.pointerId) return;
    pull = null;
    if (!p.on || !s) return;
    const from = `${p.dx}px 0px`;
    s.style.translate = '';
    if (e.type === 'pointerup' && (p.dx > 80 || p.v > 0.4)) {
        pulledFrom = from;
        void showDetails(false);
    } else if (!reducedMotion())
        animate(s, [{ translate: from }, { translate: '0px 0px' }], 'defaultSpatial', { fill: 'none' });
}

// ---- Pointers: swipe, pull down, taps, pinch ----

const pointers = new Map<number, { x: number; y: number }>();
let drag: {
    x: number;
    y: number;
    t: number;
    axis: 'x' | 'y' | null;
    lastX: number;
    lastY: number;
    lastT: number;
    vx: number;
    vy: number;
    zx: number;
    zy: number;
    skip: boolean;
    onPlayer: boolean;
    /** where the track was caught, mid-slide (px from rest) */
    base: number;
} | null = null;
let pinch: { d: number; s: number; mx: number; my: number; zx: number; zy: number } | null = null;
let lastTap = 0;
let tapTimer: ReturnType<typeof setTimeout> | undefined;
const flash = ref<'prev' | 'next' | null>(null);

function down(e: PointerEvent) {
    if ((e.target as HTMLElement).closest('button, a, .no-swipe')) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    if (pointers.size === 2) {
        // Two fingers: a pinch, never a swipe
        const [a, b] = [...pointers.values()] as [{ x: number; y: number }, { x: number; y: number }];
        pinch = {
            d: Math.hypot(a.x - b.x, a.y - b.y) || 1,
            s: zoom.s,
            mx: (a.x + b.x) / 2,
            my: (a.y + b.y) / 2,
            zx: zoom.x,
            zy: zoom.y,
        };
        if (drag?.axis || drag?.base) settle(0, pulled.value ?? 0);
        drag = null;
        return;
    }
    // The player's toolbar keeps its pointer (marked .no-swipe, never reaches here); a tap on the
    // picture of a video goes to the player
    const onPlayer = Boolean((e.target as HTMLElement).closest('.m3p'));
    const now = performance.now();
    drag = {
        x: e.clientX,
        y: e.clientY,
        t: now,
        axis: null,
        lastX: e.clientX,
        lastY: e.clientY,
        lastT: now,
        vx: 0,
        vy: 0,
        zx: zoom.x,
        zy: zoom.y,
        skip: false,
        onPlayer,
        // Caught mid-slide: it goes on from where it shows, under the finger
        base: catchTrack(),
    };
    // A drag started while the edge hint shows confirms it, however long the finger takes
    if (grouped.value) keepHint();
}
function move(e: PointerEvent) {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch && pointers.size >= 2) {
        const [a, b] = [...pointers.values()] as [{ x: number; y: number }, { x: number; y: number }];
        const s = Math.min(5, Math.max(1, (pinch.s * Math.hypot(a.x - b.x, a.y - b.y)) / pinch.d));
        // The controls leave the picture alone
        if (s > 1.05) chrome.value = false;
        const m = boxMid();
        const cx = pinch.mx - m.x;
        const cy = pinch.my - m.y;
        const k = s / pinch.s;
        zoom.s = s;
        zoom.x = cx - (cx - pinch.zx) * k + ((a.x + b.x) / 2 - pinch.mx);
        zoom.y = cy - (cy - pinch.zy) * k + ((a.y + b.y) / 2 - pinch.my);
        clampZoom();
        return;
    }
    const d = drag;
    if (!d || d.skip) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    const now = performance.now();
    const dt = Math.max(1, now - d.lastT);
    d.vx = (e.clientX - d.lastX) / dt;
    d.vy = (e.clientY - d.lastY) / dt;
    d.lastX = e.clientX;
    d.lastY = e.clientY;
    d.lastT = now;
    if (zoom.s > 1) {
        // Zoomed: the finger (or the mouse) pans the picture
        zoom.x = d.zx + dx;
        zoom.y = d.zy + dy;
        clampZoom();
        return;
    }
    if (e.pointerType === 'mouse') return;
    d.axis ??= swipeAxis(dx, dy);
    if (d.axis === 'x') {
        const i = index.value ?? 0;
        const edge = (dx > 0 && i <= 0 && !props.pagePrev) || (dx < 0 && i >= total.value - 1 && !props.pageNext);
        // Towards a gallery's edge: it resists and the next (previous) post peeks in with the finger
        const toward: 1 | -1 = dx < 0 ? 1 : -1;
        const hinting = grouped.value && decide(toward, 'x').kind === 'hint';
        const x = d.base + (edge || hinting ? rubberBand(dx, width()) : dx);
        setTrack(x);
        if (grouped.value) dotsDrag.value = -x / width();
        if (grouped.value) setPull(toward, hinting ? Math.abs(dx) / (width() * 0.25) : null);
    } else if (d.axis === 'y' && dy < 0 && pulled.value === null && canPullUp()) {
        // Up: it brings the details
        setTrack(d.base, rubberBand(dy, 260));
    } else if (d.axis === 'y' && (dy > 0 || pulled.value !== null)) {
        // Down: the picture comes along with the finger
        const y = Math.max(0, dy);
        setTrack(d.base + dx, y, pullScale(y));
        pullTo(y);
    }
}
/** A swipe up has details to bring */
const canPullUp = () => Boolean(slots.details) && !detailsOn.value;
function up(e: PointerEvent) {
    if (!pointers.has(e.pointerId)) return;
    pointers.delete(e.pointerId);
    if (grouped.value) letGoHint();
    if (pinch) {
        if (pointers.size < 2) pinch = null;
        if (zoom.s < 1.05) {
            resetZoom();
            chrome.value = true;
        }
        // The finger left on screen doesn't start a swipe
        drag = null;
        return;
    }
    const d = drag;
    drag = null;
    dotsDrag.value = null;
    if (!d || d.skip) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (grouped.value) setPull(1, null);
    const moved = Math.hypot(dx, dy) > 10;
    // Only held, or let go before it was a swipe: on to rest from there
    if (d.base && (!moved || !d.axis)) settle(d.base);
    if (moved && !d.axis) return;
    if (!moved && d.onPlayer && videoPlayer.value) return videoPlayer.value.tap(e);
    if (!moved) return tap(e);
    if (zoom.s > 1 || e.pointerType === 'mouse') return;
    if (d.axis === 'y' && dy < 0 && pulled.value === null && canPullUp()) {
        settle(d.base, rubberBand(dy, 260));
        if (Math.abs(dy) > 60 || Math.abs(d.vy) > 0.4) void showDetails(true);
        return;
    }
    const st = stage.value;
    const result = swipeDecision({
        axis: d.axis,
        dx,
        dy,
        vx: d.vx,
        vy: d.vy,
        width: st?.clientWidth ?? window.innerWidth,
        height: st?.clientHeight ?? window.innerHeight,
        hasPrev: canGo(-1),
        hasNext: canGo(1),
    });
    const tx =
        d.axis === 'x' || d.base
            ? track.value
                ? new DOMMatrixReadOnly(getComputedStyle(track.value).transform).m41
                : dx
            : 0;
    if (result === 'next') void go(1, tx);
    else if (result === 'prev') void go(-1, tx);
    else if (result === 'close') close();
    else settle(pulled.value !== null ? d.base + dx : tx, pulled.value ?? 0);
}
function cancel(e: PointerEvent) {
    pointers.delete(e.pointerId);
    pinch = null;
    if (grouped.value) {
        setPull(1, null);
        letGoHint();
    }
    if (drag) settle(pulled.value !== null ? e.clientX - drag.x : 0, pulled.value ?? 0);
    drag = null;
    dotsDrag.value = null;
}
/** A tap: double (zoom) or single (the controls come and go, or the tap zones). */
function tap(e: PointerEvent) {
    const now = performance.now();
    if (now - lastTap < 300) {
        lastTap = 0;
        clearTimeout(tapTimer);
        if (zoom.s > 1) {
            resetZoom();
            chrome.value = true;
        } else {
            zoomTo(fillZoom(), e.clientX, e.clientY);
            chrome.value = false;
        }
        return;
    }
    lastTap = now;
    const x = e.clientX;
    const w = stage.value?.clientWidth ?? window.innerWidth;
    const left = stage.value?.getBoundingClientRect().left ?? 0;
    clearTimeout(tapTimer);
    tapTimer = setTimeout(() => {
        // Waits to be sure it's not the first of a double tap
        if (props.tapZones && zoom.s === 1 && e.pointerType !== 'mouse') {
            const third = (x - left) / w;
            if (third < 1 / 3 && canGo(-1)) return zone('prev');
            if (third > 2 / 3 && canGo(1)) return zone('next');
        }
        chrome.value = !chrome.value;
    }, 300);
}
function zone(d: 'prev' | 'next') {
    flash.value = d;
    setTimeout(() => flash.value === d && (flash.value = null), 260);
    void go(d === 'next' ? 1 : -1);
}

// ---- The ⋮ menu ----

const menuOpen = ref(false);
const menuBtn = ref<HTMLElement>();
function outside(e: PointerEvent) {
    if (!menuOpen.value) return;
    const t = e.target as HTMLElement;
    if (!t.closest('.vmenu') && !menuBtn.value?.contains(t)) menuOpen.value = false;
}

// ---- The strip, and a video's toolbar in the bar of actions ----

/** What the strip and the count are about: the whole list, or the post of `groupAt` holding item `n` */
const partOf = (n: number): ViewerGroup =>
    props.groupAt ? groupOf(n, props.groupAt) : { start: 0, count: props.items.length };
const stripFor = (n: number) => viewerStrip.value && partOf(n).count > 1 && viewport.value.h >= 480;
const stripAt = computed(() => Math.min(index.value ?? closingAt.value ?? 0, props.items.length - 1));
const part = computed(() => partOf(stripAt.value));
const stripOn = computed(() => stripFor(stripAt.value));
/** A post of several pictures without its strip: the app's dots stand there */
const dotsFor = (n: number) => grouped.value && !stripFor(n) && partOf(n).count > 1;
/** What a step past the part's ends goes to, by name: another post, or another page */
const before = computed(() =>
    grouped.value ? (part.value.start > 0 ? kt('mvPreviousPost') : null) : props.pagePrev || null
);
const after = computed(() =>
    grouped.value
        ? part.value.start + part.value.count < props.items.length
            ? kt('mvNextPost')
            : null
        : props.pageNext || null
);
/** Straight to what is past the strip's ends: the strip's arrows (no hint: they say where they go) */
async function leavePart(d: 1 | -1) {
    if (index.value === null || turning.value) return;
    // The arrow leaves with its post: the keys stay the viewer's
    el.value?.focus({ preventScroll: true });
    const { start, count } = part.value;
    if (grouped.value) return void pick(d > 0 ? start + count : start - 1);
    // The page slide stands beside the page's last (or first) item
    const edge = d > 0 ? props.items.length - 1 : 0;
    if (index.value !== edge) {
        selfMove = true;
        index.value = edge;
        await nextTick();
    }
    void turnPage(d);
}
function scrub(n: number | null) {
    if (scrubAt.value === null && n !== null) {
        resetZoom(false);
        videoPlayer.value?.pause();
    }
    scrubAt.value = n;
}
async function pick(n: number) {
    const scrubbed = scrubAt.value !== null;
    restTrack();
    if (n !== index.value) {
        selfMove = scrubbed;
        index.value = n;
        await nextTick();
    }
    scrubAt.value = null;
}
/** The width its actions take: the bar's surface keeps to it when they are few (a video's controls
 *  need the whole of it) */
const dockEl = ref<HTMLElement>();
const dockW = ref<number | null>(null);
const dockSize = new ResizeObserver(() => (dockW.value = dockEl.value?.offsetWidth ?? null));
watch(
    dockEl,
    (e, was) => {
        if (was) dockSize.unobserve(was);
        // Read at once: the bar never shows at another width first
        dockW.value = e?.offsetWidth ?? null;
        if (e) dockSize.observe(e);
    },
    { flush: 'post' }
);
onBeforeUnmount(() => dockSize.disconnect());
// A video's controls are a line at the top of the bar of actions: one piece, which
// unfolds for a video and folds back for a photo
const playerEl = ref<HTMLElement>();
const deckSpring = (() => {
    const { duration, easing } = spring('slowEffects');
    return { '--t-sp': `${reducedMotion() ? 0 : duration}ms`, '--ease-sp': easing };
})();
const playerRow = computed(() => Boolean(item.value && item.value.kind !== 'image'));
/** The dock has something: the app's, its actions, or the Details button */
const dockOn = computed(() => Boolean(slots.dock || slots.actions || slots.details));
/** On a wide screen, the room an item leaves to the controls under it */
const clearOf = (it: ViewerItem | undefined, n: number) =>
    16 + (stripFor(n) ? 72 : dotsFor(n) ? 24 : 0) + (it && it.kind !== 'image' ? 66 : 0) + (slots.footer ? 44 : 0);
/** How much of a video's box the bar and the strip cover (its big play button keeps clear of them) */
function lift(it: ViewerItem, n: number): string {
    const r = ratioOf(it);
    if (wide.value || fullscreen.value || it.kind === 'image') return '0px';
    const { w, h } = viewport.value;
    const gap = r ? Math.max(0, h - w / r) / 2 : 0;
    // (between the bars the picture stands higher by this much: see `underOf`)
    const up = midway.value ? Math.min(gap, Math.max(0, (underOf(it, n) + 16 - 56) / 2)) : 0;
    return `${Math.round(Math.max(0, (stripFor(n) ? 212 : 144) - gap - up))}px`;
}
/** On a phone a picture stands in the middle of what the bars leave, not of the screen, as far up as it can
 *  go without leaving it (.midway). It stays there when they hide: it moves only when you move it */
const midway = computed(() => !wide.value && !fold.value && !fullscreen.value);
/** What an item's controls take there, over their distance from the bottom edge */
const underOf = (it: ViewerItem | undefined, n: number) =>
    (dockOn.value ? 68 : 0) +
    (stripFor(n) ? 72 : dotsFor(n) ? 24 : 0) +
    (it && it.kind !== 'image' ? 48 : 0) +
    (slots.footer ? 44 : 0);
// The height the bottom controls take, for the app's overlay (--mv-floor)
const floorEl = ref<HTMLElement>();
const floorH = ref(0);
const floorSize = new ResizeObserver(() => (floorH.value = floorEl.value?.offsetHeight ?? 0));
watch(floorEl, (e, was) => {
    if (was) floorSize.unobserve(was);
    if (e) floorSize.observe(e);
    else floorH.value = 0;
});
onBeforeUnmount(() => floorSize.disconnect());

/** The item's title; none past the last item or while a page turns */
const named = computed(() => (atEnd.value || turning.value ? null : item.value?.title || null));
const countText = computed(() => {
    if (shown.value === null) return '';
    if (atEnd.value) return props.countLabel || kt('mvEnd');
    // Of the post, for posts of several pictures; a lone picture has none
    const { start, count } = partOf(shown.value);
    return count > 1 ? `${shown.value - start + 1} / ${count}` : '';
});
/** Without the strip, the last item before another page says so beside the count */
const pageAhead = computed(() => !stripOn.value && Boolean(props.pageNext) && index.value === props.items.length - 1);
const progressValue = computed(() =>
    index.value === null || !props.items.length ? 0 : Math.min(1, (index.value + 1) / props.items.length)
);
</script>

<template>
    <dialog
        ref="el"
        class="viewer"
        :class="{
            full: fullscreen,
            bare: !chrome,
            midway,
            wide,
            side: layout === 'side',
            'fold-x': fold?.dir === 'x',
            'fold-y': fold?.dir === 'y',
            flying,
            pulling: pulled !== null,
            open: detailsOn,
        }"
        :style="{ '--mv-floor': `${floorH + 16}px` }"
        tabindex="-1"
        :aria-label="kt('mvViewer')"
        @close="index = null"
        @cancel="onCancel"
        @keydown="onKey"
        @pointerdown.capture="outside"
    >
        <div ref="veil" class="veil" aria-hidden="true" />
        <header ref="barEl" class="bar" :style="darkRoles" :inert="!chrome || detailsOver()">
            <button
                v-tip="kt('close')"
                type="button"
                class="icon-btn st glass"
                :aria-label="kt('close')"
                @click="close"
            >
                <Icon name="back" />
            </button>
            <span class="pill"
                ><slot name="title" :item="item" :index="shown"
                    ><span class="ellipsis">{{ named ?? countText }}</span
                    ><span v-if="named && countText" class="place"
                        >{{ countText
                        }}<Icon
                            v-if="pageAhead"
                            name="chevronRight"
                            :size="14"
                            :aria-label="kt('mvNextPage')" /></span></slot
            ></span>
            <span class="acts">
                <!-- A wide screen has room for the actions up here -->
                <span v-if="wide && dockOn && item" class="dock" role="toolbar" :aria-label="kt('mvActions')">
                    <slot
                        name="dock"
                        :item="item"
                        :index="shown"
                        :details-open="detailsOpen"
                        :toggle-details="toggleDetails"
                    >
                        <slot name="actions" :item="item" :index="index" />
                        <button
                            v-if="$slots.details"
                            v-tip="kt('mvDetails')"
                            type="button"
                            class="icon-btn st"
                            :class="{ on: detailsOpen }"
                            :aria-label="kt('mvDetails')"
                            :aria-expanded="detailsOpen"
                            @click="toggleDetails"
                        >
                            <Icon name="info" :filled="detailsOpen" />
                        </button>
                    </slot>
                </span>
                <button
                    v-if="wide"
                    v-tip="fullscreen ? kt('mvLeaveFullScreen') : kt('mvFullScreen')"
                    type="button"
                    class="icon-btn st"
                    :aria-label="fullscreen ? kt('mvLeaveFullScreen') : kt('mvFullScreen')"
                    @click="toggleFullscreen"
                >
                    <Icon :name="fullscreen ? 'fullscreenExit' : 'fullscreen'" />
                </button>
                <button
                    v-if="$slots.more && item"
                    ref="menuBtn"
                    v-tip="kt('mvMore')"
                    type="button"
                    class="icon-btn st"
                    :aria-label="kt('mvMore')"
                    :aria-expanded="menuOpen"
                    @click="menuOpen = !menuOpen"
                >
                    <Icon name="more" />
                </button>
            </span>
            <span v-if="progress && index !== null" class="progress" aria-hidden="true"
                ><span :style="{ transform: `scaleX(${progressValue})` }"
            /></span>
        </header>
        <Transition name="vmenu">
            <div v-if="menuOpen && item" class="vmenu" role="menu" @click="menuOpen = false">
                <slot name="more" :item="item" :index="index" :in-menu="true" />
            </div>
        </Transition>

        <div ref="body" class="body" :class="{ split: split !== null && !fold }" :style="splitStyle">
            <div
                ref="stage"
                class="stage"
                :inert="detailsOver()"
                @pointerdown="down"
                @pointermove="move"
                @pointerup="up"
                @pointercancel="cancel"
                @dblclick.prevent
            >
                <div ref="track" class="track" :class="{ 'hide-cur': hideCur }">
                    <div
                        v-for="n in slides"
                        :key="n"
                        class="slide"
                        :class="{ cur: n === shown }"
                        :style="{
                            transform: `translateX(calc(${n - (shown ?? 0)} * (100% + ${GAP}px)))`,
                            '--clear': `${clearOf(items[n], n)}px`,
                            '--under': `${underOf(items[n], n)}px`,
                        }"
                        :aria-hidden="n !== shown"
                    >
                        <div v-if="n >= items.length" class="end-slide"><slot name="end" /></div>
                        <div
                            v-else
                            class="box"
                            :class="{ sized: ratioOf(items[n]!) !== null }"
                            :style="boxStyle(items[n]!)"
                        >
                            <div class="zoomer" :class="{ eased: zoomAnimating }" :style="n === shown ? zoomStyle : {}">
                                <template v-if="items[n]!.kind === 'image'">
                                    <img
                                        v-if="items[n]!.poster && (scrubAt !== null || !settled.has(items[n]!.src))"
                                        class="pic low"
                                        :src="items[n]!.poster"
                                        alt=""
                                        draggable="false"
                                        @load="measured(items[n]!.poster!, $event)"
                                    />
                                    <img
                                        v-if="items[n]!.src && scrubAt === null"
                                        :key="items[n]!.src"
                                        class="pic"
                                        :class="{ in: loaded.has(items[n]!.src) }"
                                        :src="items[n]!.src"
                                        :alt="items[n]!.title ?? ''"
                                        draggable="false"
                                        @load="arrived(items[n]!.src, $event)"
                                    />
                                    <span
                                        v-if="!items[n]!.src || (!items[n]!.poster && !loaded.has(items[n]!.src))"
                                        class="wait"
                                        ><ShapeLoader small :label="kt('loading')"
                                    /></span>
                                </template>
                                <component
                                    :is="player"
                                    v-else-if="n === shown && scrubAt === null"
                                    :key="items[n]!.src"
                                    :ref="setPlayer(n)"
                                    class="pic in vid"
                                    :style="{ ...darkRoles, '--m3p-bottom': lift(items[n]!, n) }"
                                    :bar-in="playerEl ?? null"
                                    v-bind="playerProps?.(items[n]!) ?? {}"
                                    :source="sourceOf(items[n]!)"
                                    :poster="items[n]!.poster"
                                    :label="items[n]!.title ? kt('mvVideoNamed', items[n]!.title) : kt('mvVideo')"
                                    autoplay
                                    loop
                                    managed-fullscreen
                                    :fullscreen="fullscreen"
                                    delegate-taps
                                    @fullscreen="toggleFullscreen"
                                    @chrome="onPlayerChrome"
                                    @size="(w: number, h: number) => videoSize(items[n]!, w, h)"
                                />
                                <img
                                    v-else-if="items[n]!.poster"
                                    class="pic in"
                                    :src="items[n]!.poster"
                                    alt=""
                                    draggable="false"
                                />
                            </div>
                        </div>
                    </div>
                    <!-- The next (or previous) page, beside the last (or first) item -->
                    <div
                        v-for="d in turnSides"
                        :key="`turn${d}`"
                        class="slide"
                        :style="{ transform: `translateX(calc(${d} * (100% + ${GAP}px)))` }"
                        aria-hidden="true"
                    >
                        <div class="end-slide turn">
                            <ShapeLoader v-if="turning === d" :label="kt('mvLoadingPage')" />
                            <Icon v-else :name="d > 0 ? 'chevronRight' : 'chevronLeft'" :size="28" />
                            <span>{{ turning === d ? turnLabel : d > 0 ? pageNext : pagePrev }}</span>
                        </div>
                    </div>
                </div>
                <span v-if="tapZones" class="zone l" :class="{ on: flash === 'prev' }" aria-hidden="true" />
                <span v-if="tapZones" class="zone r" :class="{ on: flash === 'next' }" aria-hidden="true" />
                <!-- The app's own layer over the stage (Stash: a post's dots and the next post peeking in) -->
                <slot name="overlay" :group="group" :bare="fullscreen && !chrome" :fullscreen="fullscreen" />
                <button
                    v-if="canGo(-1)"
                    v-tip="index === 0 && pagePrev ? kt('mvPreviousPage') : kt('mvPrevious')"
                    type="button"
                    class="nav prev st"
                    :aria-label="index === 0 && pagePrev ? kt('mvPreviousPage') : kt('mvPrevious')"
                    @click="go(-1)"
                >
                    <Icon name="chevronLeft" :size="28" />
                </button>
                <button
                    v-if="canGo(1)"
                    v-tip="index === total - 1 && pageNext ? kt('mvNextPage') : kt('mvNext')"
                    type="button"
                    class="nav next st"
                    :aria-label="index === total - 1 && pageNext ? kt('mvNextPage') : kt('mvNext')"
                    @click="go(1)"
                >
                    <Icon name="chevronRight" :size="28" />
                </button>
            </div>
            <!-- What you do with the picture, near the thumb -->
            <div v-if="item" ref="floorEl" class="floor" :style="darkRoles" :inert="!chrome || detailsOver()">
                <div v-if="$slots.footer" class="foot"><slot name="footer" :item="item" :index="index" /></div>
                <!-- From post to post it fades: another post's pictures never slide past -->
                <Transition name="post" mode="out-in">
                    <ViewerStrip
                        v-if="stripOn"
                        :key="part.start"
                        :items="items"
                        :index="stripAt"
                        :first="part.start"
                        :last="part.start + part.count - 1"
                        :before="before"
                        :after="after"
                        @scrub="scrub"
                        @leave="leavePart"
                        @pick="pick"
                    />
                </Transition>
                <div
                    class="deck"
                    :class="{ playing: playerRow, hollow: !playerRow && (wide || !dockOn) }"
                    :style="{ ...deckSpring, '--dock-w': dockW ? `${dockW}px` : '100%' }"
                >
                    <div ref="playerEl" class="player-row" :inert="!playerRow" />
                    <div v-if="!wide && dockOn" ref="dockEl" class="dock" role="toolbar" :aria-label="kt('mvActions')">
                        <slot
                            name="dock"
                            :item="item"
                            :index="shown"
                            :details-open="detailsOpen"
                            :toggle-details="toggleDetails"
                        >
                            <slot name="actions" :item="item" :index="index" />
                            <button
                                v-if="$slots.details"
                                v-tip="kt('mvDetails')"
                                type="button"
                                class="icon-btn st"
                                :class="{ on: detailsOpen }"
                                :aria-label="kt('mvDetails')"
                                :aria-expanded="detailsOpen"
                                @click="toggleDetails"
                            >
                                <Icon name="info" :filled="detailsOpen" />
                            </button>
                        </slot>
                    </div>
                </div>
            </div>
            <div class="dim" :class="{ on: detailsOver() }" aria-hidden="true" @click="showDetails(false)" />
            <div
                v-if="$slots.details && item"
                ref="sheetEl"
                class="sheet"
                :class="{ away: detailsAway }"
                :inert="!detailsOn"
                :style="darkRoles"
                role="region"
                tabindex="-1"
                :aria-label="kt('mvDetails')"
                @pointerdown="panelDown"
                @pointermove="panelMove"
                @pointerup="panelUp"
                @pointercancel="panelUp"
            >
                <div
                    v-if="layout === 'side' && !fold"
                    v-tip="kt('mvDragToResize')"
                    class="splitter no-swipe"
                    role="separator"
                    tabindex="0"
                    aria-orientation="vertical"
                    :aria-label="kt('mvResize')"
                    :aria-valuenow="Math.round((split ?? 0.3) * 100)"
                    aria-valuemin="20"
                    aria-valuemax="60"
                    @pointerdown="splitDown"
                    @pointermove="splitMove"
                    @pointerup="splitUp"
                    @pointercancel="splitUp"
                    @dblclick="setSplit(null)"
                    @keydown="splitKey2"
                >
                    <span class="grip" />
                </div>
                <div v-if="!fold" class="sheet-head">
                    <h2>{{ kt('mvDetails') }}</h2>
                    <button
                        v-tip="kt('close')"
                        type="button"
                        class="icon-btn st"
                        :aria-label="kt('close')"
                        @click="showDetails(false)"
                    >
                        <Icon name="close" />
                    </button>
                </div>
                <div class="details"><slot name="details" :item="item" :index="shown" /></div>
            </div>
        </div>
    </dialog>
</template>

<style scoped>
.viewer {
    width: 100vw;
    max-width: none;
    height: 100dvh;
    max-height: none;
    margin: 0;
    padding: 0;
    border: none;
    background: var(--stage);
    color: var(--on-stage);
    display: none;
    overscroll-behavior: contain;
    overflow: hidden;
    outline: none;
}
.viewer[open] {
    display: block;
}
.viewer::backdrop {
    background: var(--stage);
}
/* Flying from or to a tile: the page shows through while the veil (the stage's colour) fades */
.viewer.flying,
.viewer.pulling {
    background: transparent;
}
.viewer.flying::backdrop,
.viewer.pulling::backdrop {
    background: transparent;
}
/* Pulled down, or on its way to a tile: the picture alone, over the page */
.viewer.flying .slide:not(.cur),
.viewer.pulling .slide:not(.cur) {
    visibility: hidden;
}
.pulling .bar,
.pulling .floor,
.pulling .nav,
.pulling .sheet {
    opacity: 0;
}
.veil {
    position: fixed;
    z-index: -1;
    inset: 0;
    background: var(--stage);
    pointer-events: none;
}
.hide-cur .slide.cur .box {
    visibility: hidden;
}
/* Round buttons and the title's pill at the top, 12 px from the edges, on the dark surface let through a
   little. They come and go with the controls at the bottom (a tap), sliding a little way out. */
.bar {
    position: absolute;
    inset: 0 0 auto;
    z-index: 3;
    display: grid;
    grid-template-columns: minmax(max-content, 1fr) minmax(0, auto) minmax(max-content, 1fr);
    align-items: center;
    gap: 8px;
    padding: calc(12px + env(safe-area-inset-top)) 12px 0;
    pointer-events: none;
    transition:
        opacity 0.2s var(--ease),
        translate 0.25s var(--ease-decel);
}
.bar > * {
    pointer-events: auto;
}
.bare .bar {
    opacity: 0;
    translate: 0 -12px;
}
.bare .bar > * {
    pointer-events: none;
}
.bar .icon-btn,
.bar :deep(.icon-btn) {
    width: 44px;
    height: 44px;
    border-radius: 22px;
    color: var(--on-stage);
}
.bar :deep(.icon-btn.on) {
    color: var(--primary);
}
.glass,
.acts,
.pill,
.foot,
.deck::before {
    background: color-mix(in srgb, var(--sc) 96%, transparent);
}
.acts {
    justify-self: end;
    display: flex;
    align-items: center;
    border-radius: 22px;
}
.acts:not(:has(> *)) {
    display: none;
}
.pill {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    box-sizing: border-box;
    min-width: 0;
    max-width: 100%;
    height: 44px;
    padding: 0 18px;
    border-radius: 22px;
    color: var(--on-stage);
    font-size: 14px;
    font-weight: 600;
    line-height: 1.25;
    white-space: nowrap;
}
/* Nothing to say (a lone picture without a title): its place stays, so the buttons keep theirs */
.pill:not(:has(> :not(:empty))) {
    visibility: hidden;
}
.pill :deep(> *) {
    max-width: 100%;
}
.place {
    font-size: 12px;
    font-weight: 500;
    font-variant-numeric: tabular-nums;
}
/* A wide screen: the title beside Back, the actions on the right */
.wide .bar {
    grid-template-columns: auto minmax(0, 1fr) auto;
    padding: calc(12px + env(safe-area-inset-top)) 16px 0;
}
.wide .pill {
    justify-self: start;
    align-items: flex-start;
}
.progress {
    position: absolute;
    inset: 0 0 auto;
    height: 3px;
    background: color-mix(in srgb, var(--on-stage) 14%, transparent);
}
.progress > span {
    display: block;
    height: 100%;
    background: var(--primary);
    transform-origin: left;
    transition: transform 0.35s var(--ease-decel);
}
/* The ⋮ menu: under the bar, on the right */
.vmenu {
    position: absolute;
    z-index: 4;
    top: calc(64px + env(safe-area-inset-top));
    right: 12px;
    min-width: 200px;
    display: flex;
    flex-direction: column;
    padding: 6px 0;
    border-radius: 16px;
    background: var(--stage-menu);
    box-shadow: 0 6px 24px color-mix(in srgb, var(--stage) 50%, transparent);
    transform-origin: top right;
}
.vmenu :deep(> button),
.vmenu :deep(> a),
.vmenu :deep(> span > button) {
    display: flex;
    align-items: center;
    justify-content: flex-start;
    gap: 12px;
    width: 100%;
    height: 48px;
    padding: 0 16px;
    border: none;
    border-radius: 0;
    background: none;
    color: var(--on-stage);
    font: inherit;
    font-size: 14px;
    text-decoration: none;
    cursor: pointer;
}
.vmenu-enter-active {
    transition:
        opacity 0.15s var(--ease),
        scale 0.2s var(--ease-decel);
}
.vmenu-leave-active {
    transition: opacity 0.12s var(--ease);
}
.vmenu-enter-from {
    opacity: 0;
    scale: 0.92;
}
.vmenu-leave-to {
    opacity: 0;
}
.body,
.stage {
    position: absolute;
    inset: 0;
}
.stage {
    overflow: hidden;
    touch-action: none;
    user-select: none;
    -webkit-user-select: none;
}
.track {
    position: absolute;
    inset: 0;
    will-change: transform;
}
.slide {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    container-type: size;
}
/* A wide screen: between the bars, clear of what this item's controls take (--clear) */
.wide:not(.full) .slide {
    top: calc(68px + env(safe-area-inset-top));
    bottom: var(--clear);
}
/* Beside the details, up to their card */
.body {
    --mv-mid: 50%;
}
.side.open:not(.full) .body {
    --mv-mid: calc(50% - var(--sheet-w) / 2 - 16px);
}
.fold-x .body {
    --mv-mid: calc(var(--fold-a) / 2);
}
.side.open:not(.full) .slide {
    padding-right: calc(var(--sheet-w) + 32px);
}
.fold-x .slide {
    padding-right: calc(100% - var(--fold-a));
}
.fold-y .slide {
    bottom: calc(100dvh - var(--fold-a));
}
/* The box: the item's shape (when known) fitted in the stage; both pictures fill it the same way,
   so the full one replaces the low one without moving */
.box {
    position: relative;
    width: 100%;
    height: 100%;
}
.box.sized {
    width: min(100cqw, 100cqh * var(--r));
    height: auto;
    aspect-ratio: var(--r);
    max-height: 100cqh;
}
/* A phone: midway between the bars (56 px of them at the top, --under and its margin at the bottom), never past
   the top of the screen */
.midway .box:not(.sized) {
    translate: 0
        calc((56px + env(safe-area-inset-top) - var(--under) - max(16px, env(safe-area-inset-bottom) + 8px)) / 2);
}
.midway .box.sized {
    translate: 0
        max(
            (56px + env(safe-area-inset-top) - var(--under) - max(16px, env(safe-area-inset-bottom) + 8px)) / 2,
            (min(100cqh, 100cqw / var(--r)) - 100cqh) / 2
        );
}
.zoomer {
    position: absolute;
    inset: 0;
    transform-origin: center;
}
.zoomer.eased {
    transition: transform 0.3s var(--ease-decel);
}
.pic {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: contain;
    -webkit-user-drag: none;
}
/* An HDR picture comes up in standard range, like its thumbnail, and lights up slowly once it has
   landed (the brightness, not only the picture, would otherwise jump at the swap) */
.pic:not(.low) {
    opacity: 0;
    dynamic-range-limit: standard;
    transition:
        opacity 0.2s var(--ease),
        dynamic-range-limit 1.2s var(--ease) 0.2s;
}
.pic.in {
    opacity: 1;
    dynamic-range-limit: no-limit;
}
.viewer.flying .pic {
    dynamic-range-limit: standard;
}
.vid {
    background: var(--stage);
}
.wait {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    background: color-mix(in srgb, var(--on-stage) 4%, transparent);
    border-radius: 4px;
}
.end-slide {
    display: grid;
    place-items: center;
    width: 100%;
    height: 100%;
    padding: 24px;
}
/* The page slide: a loader (or the arrow while dragged towards it) and the page's name */
.end-slide.turn {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 12px;
    font-size: 15px;
    color: color-mix(in srgb, var(--on-stage) 80%, transparent);
}
/* One line over the actions */
.foot {
    display: flex;
    align-items: center;
    gap: 8px;
    box-sizing: border-box;
    max-width: 100%;
    height: 32px;
    padding: 0 14px;
    border-radius: 16px;
    color: var(--on-stage);
    font-size: 13px;
    font-weight: 500;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}
.foot:not(:has(> *)) {
    display: none;
}
.zone {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 33.3%;
    pointer-events: none;
    opacity: 0;
    transition: opacity 0.25s var(--ease);
}
.zone.l {
    left: 0;
    background: linear-gradient(to right, color-mix(in srgb, var(--on-stage) 14%, transparent), transparent);
}
.zone.r {
    right: 0;
    background: linear-gradient(to left, color-mix(in srgb, var(--on-stage) 14%, transparent), transparent);
}
.zone.on {
    opacity: 1;
    transition-duration: 0.06s;
}
.nav {
    position: absolute;
    z-index: 2;
    top: 50%;
    translate: 0 -50%;
    display: grid;
    place-items: center;
    width: 48px;
    height: 48px;
    border: none;
    border-radius: 24px;
    background: color-mix(in srgb, var(--stage) 55%, transparent);
    color: var(--on-stage);
    cursor: pointer;
    transition: opacity 0.2s var(--ease);
}
.prev {
    left: 8px;
}
.next {
    right: 8px;
}
.side.open:not(.full) .next {
    right: calc(var(--sheet-w) + 40px);
}
.fold-x .next {
    right: calc(100% - var(--fold-a) + 8px);
}
.bare .nav {
    opacity: 0;
    pointer-events: none;
}
@media (hover: none) {
    .nav {
        display: none;
    }
}
/* The details, on a solid surface like the editor's controls: a panel from the right edge, over the
   dimmed picture and its controls */
.dim {
    position: absolute;
    inset: 0;
    z-index: 5;
    background: color-mix(in srgb, var(--stage) 60%, transparent);
    opacity: 0;
    pointer-events: none;
    transition: opacity 0.25s var(--ease);
}
.dim.on {
    opacity: 1;
    pointer-events: auto;
}
.sheet {
    position: absolute;
    z-index: 6;
    top: 0;
    right: 0;
    bottom: 0;
    box-sizing: border-box;
    width: min(360px, 88%);
    display: flex;
    flex-direction: column;
    padding-top: env(safe-area-inset-top);
    border-radius: 28px 0 0 28px;
    overflow: hidden;
    background: var(--sc);
    color: var(--on-surface);
    outline: none;
    touch-action: pan-y;
}
/* Not `display: none`: what flies out of it over the picture (Frames' reactions) still shows */
.sheet.away {
    visibility: hidden;
}
.full .sheet {
    display: none;
}
.sheet-head {
    flex: none;
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 12px 8px 4px 20px;
}
.sheet-head h2 {
    margin: 0;
    font-size: 18px;
    font-weight: 600;
}
.details {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    touch-action: pan-y;
    overscroll-behavior: contain;
    padding: 4px 16px calc(16px + env(safe-area-inset-bottom)) 20px;
}
/* Beside the picture (lib/sideBySide.ts decides): a card 16 px from the edges, under the top bar */
.side .body {
    --sheet-w: min(380px, 40%);
}
.side .body.split {
    --sheet-w: calc(var(--split) * 100%);
}
.side .sheet {
    z-index: 2;
    top: calc(68px + env(safe-area-inset-top));
    right: 16px;
    bottom: 16px;
    width: var(--sheet-w);
    padding-top: 0;
    border-radius: 28px;
}
/* The line on its left edge: a wide target that takes its own pointer */
.splitter {
    position: absolute;
    inset: 0 auto 0 0;
    z-index: 1;
    display: grid;
    place-items: center;
    width: 16px;
    cursor: col-resize;
    touch-action: none;
}
.splitter .grip {
    width: 4px;
    height: 40px;
    border-radius: 2px;
    background: color-mix(in srgb, var(--on-sv) 40%, transparent);
    transition:
        background 0.15s var(--ease),
        scale 0.15s var(--ease);
}
.splitter:hover .grip,
.splitter:focus-visible .grip,
.splitter:active .grip {
    background: var(--primary);
    scale: 1.2;
}
/* A fold with the hinge upright (lib/fold.ts): the card on the second side, 16 px inside it; the
   picture on the first, up to the hinge */
.fold-x .body {
    --sheet-w: calc(100% - var(--fold-b) - 32px);
}
/* With the hinge across (tabletop): the picture above it, the details filling the lower side */
.fold-y .sheet {
    z-index: 2;
    top: auto;
    left: 0;
    width: auto;
    height: calc(100dvh - var(--fold-a));
    padding-top: calc(var(--fold-b) - var(--fold-a) + 12px);
    border-radius: 0;
}
.floor {
    position: absolute;
    z-index: 1;
    left: 16px;
    right: 16px;
    bottom: max(16px, calc(env(safe-area-inset-bottom) + 8px));
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 12px;
    pointer-events: none;
    transition:
        opacity 0.2s var(--ease),
        translate 0.3s var(--ease-decel);
}
.floor > * {
    pointer-events: auto;
}
.floor[inert] > * {
    pointer-events: none;
}
.bare .floor {
    opacity: 0;
    translate: 0 24px;
}
.side.open:not(.full) .floor {
    right: calc(var(--sheet-w) + 48px);
}
.fold-y .floor {
    bottom: calc(100dvh - var(--fold-a) + 12px);
}
.floor > .strip {
    align-self: stretch;
    margin: 0 -16px;
}
.post-enter-active,
.post-leave-active {
    transition: opacity 0.12s var(--ease);
}
.post-enter-from,
.post-leave-to {
    opacity: 0;
}
.deck {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: center;
    width: 100%;
    max-width: 440px;
    color: var(--on-stage);
}
.floor > .deck {
    pointer-events: none;
}
.deck > * {
    position: relative;
    pointer-events: auto;
}
.floor[inert] .deck > * {
    pointer-events: none;
}
/* Its surface: as wide as the actions, the whole width with a video's controls. Only this window over it
   moves between the two, so nothing on it does */
.deck::before {
    content: '';
    position: absolute;
    inset: 0;
    clip-path: inset(0 calc((100% - var(--dock-w)) / 2) round 34px);
    transition: clip-path var(--t-sp) var(--ease-sp);
}
.deck.playing::before {
    clip-path: inset(0 0 round 34px);
}
/* Nothing in it (a photo on a wide screen): no room kept for it */
.deck.hollow {
    margin-top: -12px;
}
.deck.hollow::before {
    display: none;
}
/* Nothing in it to cut while it folds: what it holds fades in once there is room (the time over the
   handle rises out of the bar) */
.player-row {
    box-sizing: border-box;
    width: 100%;
    height: 0;
    padding: 0 10px 0 8px;
    opacity: 0;
    transition:
        height var(--t-sp) var(--ease-sp),
        opacity 0.12s var(--ease);
}
.playing > .player-row {
    height: 48px;
    padding-top: 6px;
    opacity: 1;
    transition:
        height var(--t-sp) var(--ease-sp),
        opacity 0.2s var(--ease) 0.12s;
}
.wide .deck {
    max-width: 720px;
}
/* Alone in its bar */
.playing > .player-row:last-child {
    height: 54px;
    padding-bottom: 6px;
}
.dock {
    box-sizing: border-box;
    display: flex;
    align-items: center;
}
.dock:not(:has(> *)) {
    display: none;
}
.floor .dock {
    justify-content: space-between;
    gap: 4px;
    width: 100%;
    height: 68px;
    padding: 0 12px;
}
/* Few actions: together in the middle, in a bar no wider than them */
.floor .dock:not(:has(> :nth-child(4))) {
    justify-content: center;
    gap: 16px;
    width: auto;
}
.dock :deep(.icon-btn) {
    color: var(--on-stage);
}
.dock :deep(.icon-btn.on) {
    color: var(--primary);
}
.dock :deep(.btn) {
    min-width: 0;
    white-space: nowrap;
}
.floor .dock :deep(.icon-btn) {
    width: 48px;
    height: 48px;
    border-radius: 24px;
}
.floor .dock :deep(.btn) {
    height: 48px;
    padding: 0 24px;
    border-radius: 24px;
    font-size: 15px;
}
.bar .dock :deep(.btn) {
    height: 44px;
    padding: 0 20px;
    border-radius: 22px;
}
/* A narrow phone: five actions and the main one's label fit */
@media (max-width: 420px) {
    .floor .dock {
        gap: 2px;
        padding: 0 10px;
    }
    .floor .dock :deep(.icon-btn) {
        width: 44px;
    }
    .floor .dock :deep(.btn) {
        padding: 0 12px;
        gap: 6px;
    }
}
/* Narrower still: the main action is its icon alone (its label stays for screen readers) */
@media (max-width: 345px) {
    .floor .dock :deep(.btn) {
        gap: 0;
        font-size: 0;
    }
}
@media (prefers-reduced-motion: reduce) {
    .viewer[open] {
        animation: none;
    }
    .pic,
    .bar,
    .floor,
    .dim,
    .zoomer.eased,
    .progress > span {
        transition: none;
    }
}
</style>
