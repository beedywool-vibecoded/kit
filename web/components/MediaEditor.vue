<script setup lang="ts">
// The media editor of Frames and Stash: one photo (or a video, Frames), never destructive here: the
// file is only read, and what Save does is the app's (`save`, `actions`: Frames replaces the item or
// adds a copy, Stash makes a new picture for My stash, Send to or Download). Immersive and dark on
// every screen, like Google Photos' editor and the viewer it opens from (the app's dark roles,
// lib/editorTheme.ts): Cancel on the left of the top bar, Undo, Redo and the Save split button on the
// right; the picture centred both ways in all the space left (EditorStage, the same margins whatever
// the tool); the tools as tabs (a picture: Crop, Adjust, Filters, Markup; a video: Trim, Crop, Adjust,
// Filters, Cover). The controls sit on a solid surface apart from the black stage: stacked, the open
// tool's panel and the tabs make one sheet at the bottom; side by side (lib/sideBySide.ts: a wide
// screen, an open foldable, a phone on its side, the person's setting), a card on the right. On a
// foldable the browser reports (lib/fold.ts) the split sits on the hinge: the picture on one side, the
// tools on the other. That surface is as tall as the open tool needs and glides to the next tool's
// height, the picture re-fitting as it goes.
//
// Pictures are drawn in the browser (lib/editorRender.ts, the new file at full size: `ctx.picture()`);
// a video is previewed here (each frame drawn with the crop and colours) and made by the app's server
// (Frames: lib/editorVideo.ts' request, an ffmpeg job). Teleport it to the body (out of a viewer's
// bar) and mount it while open: it opens on mount and says `close` when done.
import { computed, nextTick, onBeforeUnmount, onMounted, provide, reactive, ref, shallowRef, watch } from 'vue';
import Icon, { type IconName } from './Icon.vue';
import ShapeLoader from './ShapeLoader.vue';
import EditorStage from './EditorStage.vue';
import CropPanel from './EditorCropPanel.vue';
import AdjustPanel from './EditorAdjustPanel.vue';
import FilterPanel from './EditorFilterPanel.vue';
import MarkupPanel from './EditorMarkupPanel.vue';
import EditorSave, { type SaveItem } from './EditorSave.vue';
import ElementProps from './EditorElementProps.vue';
import TrimPanel from './EditorTrimPanel.vue';
import { createSession, provideSession, type Session, type Tool } from '../lib/editorSession';
import './mediaEditor.css';
import { lockScroll, unlockScroll } from '../lib/scrollLock';
import { animate, reducedMotion, springAt } from '../lib/motion';
import { confirmAction } from '../lib/confirm';
import { toastError } from '../lib/ui';
import { kt } from '../lib/kitText';
import { cropOf, outputSize, type Size } from '../lib/editorGeometry';
import { editedName, limitSize, outputType, type Pt } from '../lib/editorModel';
import { exportPicture, fontsReady, forgetColors, loadPicture, workingCopy, type Loaded } from '../lib/editorRender';
import { setActiveStickers, type StickerSet } from '../lib/editorStickers';
import { darkRoles, READOUT } from '../lib/editorTheme';
import { usePillGlide } from '../lib/pillGlide';
import { useSideBySide, useViewport } from '../lib/sideBySide';
import { foldVars } from '../lib/fold';

/** What the app's save and actions get: the edit, the new file, the busy veil */
export interface EditorContext {
    session: Session;
    /** the video being edited (`kind: 'video'`), or null */
    video: HTMLVideoElement | null;
    /** The new picture at the picture's own size (made again only after a change), its size; null
     *  when it failed (a toast said why) */
    picture(): Promise<{ file: File; size: Size } | null>;
    /** Runs a save: the busy veil over the stage with `line` (changed with `progress`), nothing chosen;
     *  an error becomes a toast */
    run(work: (progress: (line: string) => void) => Promise<void>, line?: string): Promise<void>;
    /** Closes the editor without asking (after a save) */
    close(): void;
}
/** One more item of the Save menu (before Start over), disabled while a save runs */
export interface EditorAction {
    label: string;
    icon: IconName;
    hint?: string;
    disabled?: (ctx: EditorContext) => boolean;
    run: (ctx: EditorContext) => void | Promise<void>;
}

const props = withDefaults(
    defineProps<{
        kind?: 'image' | 'video';
        /** the file's address (this site's; blob: and data: too; another site's through `proxy`) */
        src: string;
        /** the file's name: a new file is named "<name> (edited)" */
        name?: string;
        /** a video's length when its file doesn't tell */
        duration?: number;
        /** the app's stickers (lib/editorStickers.ts); none: no Stickers in Markup */
        stickers?: StickerSet | null;
        /** another site's picture: the address on this one that serves it (Stash: e621's), or null */
        proxy?: (url: URL) => string | null;
        /** the tool open first (Crop for a picture, Trim for a video) */
        startTool?: Tool;
        /** the Save button's words (kitText's `edSave`) */
        saveLabel?: string;
        /** Save waits for this (Frames: until the server said what may be done) */
        saveReady?: boolean;
        /** the Save menu's own items, before Start over */
        actions?: EditorAction[];
        /** runs before the file loads (Frames asks its server what may be done); a throw shows its message */
        prepare?: () => Promise<void>;
        /** edge to edge: the picture on the whole screen, the tools in a floating card over it (stacked
         *  only: beside the picture on a wide screen, and on a fold, nothing changes) */
        edge?: boolean;
    }>(),
    {
        kind: 'image',
        name: '',
        duration: 0,
        stickers: null,
        proxy: undefined,
        startTool: undefined,
        saveLabel: undefined,
        saveReady: true,
        actions: () => [],
        prepare: undefined,
        edge: false,
    }
);
const emit = defineEmits<{ save: [ctx: EditorContext]; close: [] }>();

const s = createSession(props.kind, props.stickers);
provideSession(s);
setActiveStickers(props.stickers);
const isVideo = props.kind === 'video';
const dlg = ref<HTMLDialogElement>();
const stageRef = ref<InstanceType<typeof EditorStage>>();
const propsRef = ref<InstanceType<typeof ElementProps>>();
const videoEl = ref<HTMLVideoElement>();

// ---- The tools under the picture, or in a card beside it (lib/sideBySide.ts), on the hinge of a fold ----
const side = useSideBySide(900);
const viewport = useViewport();
/** The fold the layout splits on: upright beside, across stacked */
const fold = computed(() => {
    const f = viewport.value.fold;
    return f && (f.dir === 'x') === side.value ? f : null;
});

// ---- Edge to edge: the picture on the whole screen, the card of tools floating over it ----
const edgeOn = computed(() => props.edge && !side.value && !fold.value);
const dockEl = ref<HTMLElement>();
const barBox = ref<HTMLElement>();
const tabsEl = ref<HTMLElement>();
const pillEl = ref<HTMLElement>();
const readoutEl = ref<HTMLElement | null>(null);
// Adjust and Filters: nothing to aim at on the picture, so the number can stand on it
const looking = computed(() => s.tool === 'adjust' || s.tool === 'filters');
provide(
    READOUT,
    computed(() => (edgeOn.value && looking.value ? readoutEl.value : null))
);
usePillGlide(tabsEl, pillEl, { items: '.tab', active: '.tab.on', on: () => edgeOn.value }, () => [
    s.tool,
    edgeOn.value,
]);
/** What the bar and the card lie over at the top and the bottom of the screen, the card as it glides */
const over = reactive({ top: 0, bottom: 0 });
let overRo: ResizeObserver | null = null;
function measureOver() {
    const d = dockEl.value;
    const b = barBox.value;
    if (d) over.bottom = Math.max(0, window.innerHeight - d.offsetTop);
    if (b) over.top = b.offsetTop + b.offsetHeight + 8;
}
onMounted(() => {
    overRo = new ResizeObserver(measureOver);
    if (dockEl.value) overRo.observe(dockEl.value);
    if (barBox.value) overRo.observe(barBox.value);
});
onBeforeUnmount(() => overRo?.disconnect());
// How far a tall picture may go on under the bar and the card: all the way while its light and colours
// change, never while something on it is aimed at (its corners, a caption). It glides between the two.
const under = ref(0);
let underRaf = 0;
watch(
    looking,
    (on) => {
        const from = under.value;
        const to = on ? 1 : 0;
        cancelAnimationFrame(underRaf);
        if (reducedMotion()) return void (under.value = to);
        const t0 = performance.now();
        const step = (t: number) => {
            const k = springAt('slowEffects', Math.max(0, t - t0));
            under.value = from + (to - from) * k;
            if (k < 1) underRaf = requestAnimationFrame(step);
        };
        underRaf = requestAnimationFrame(step);
    },
    { immediate: true }
);
onBeforeUnmount(() => cancelAnimationFrame(underRaf));
/** The room left around the picture: the bar and the card, less what a tall picture takes of them */
const room = computed(() => {
    if (!edgeOn.value) return { top: 0, bottom: 0 };
    const { w, h } = viewport.value;
    const c = cropOf(s.src, s.state.geometry);
    const spare = Math.max(0, h - (c.h / Math.max(1, c.w)) * w);
    const bottom = Math.min(over.bottom, Math.max(0, spare - over.top));
    const top = Math.min(over.top, spare);
    const u = under.value;
    return { top: over.top + (top - over.top) * u, bottom: over.bottom + (bottom - over.bottom) * u };
});

// ---- The file ----
const failed = ref('');
const loaded = shallowRef<Loaded | null>(null);

async function load() {
    failed.value = '';
    try {
        await props.prepare?.();
        if (isVideo) {
            const v = videoEl.value!;
            v.src = props.src;
            await new Promise<void>((ok, ko) => {
                v.onloadeddata = () => ok();
                v.onerror = () => ko(new Error(kt('edVideoDidntLoad')));
            });
            s.begin({ w: v.videoWidth, h: v.videoHeight }, v.duration || props.duration || 0);
            s.source = v;
        } else {
            const [l] = await Promise.all([loadPicture(props.src, props.proxy), fontsReady()]);
            loaded.value = l;
            s.begin(l.size);
            // The preview draws a copy at the screen's size; the original is only drawn to save
            s.source = await workingCopy(l);
        }
    } catch (e) {
        failed.value = e instanceof Error ? e.message : kt('edLoadFailed');
    }
}

// ---- A video: it plays inside the cut ----
const playing = ref(false);
const now = ref(0);
function onTime() {
    const v = videoEl.value;
    if (!v) return;
    now.value = v.currentTime;
    if (s.tool !== 'cover' && v.currentTime >= s.video.end - 0.02) {
        v.currentTime = s.video.start;
        if (!playing.value) v.pause();
    }
}
function togglePlay() {
    const v = videoEl.value;
    if (!v) return;
    if (v.paused) {
        if (v.currentTime < s.video.start || v.currentTime >= s.video.end - 0.05) v.currentTime = s.video.start;
        void v.play();
    } else v.pause();
}
watch(
    () => s.video.mute,
    (m) => videoEl.value && (videoEl.value.muted = m)
);

// ---- Tools ----
const TOOLS = computed<{ id: Tool; label: string; icon: IconName }[]>(() =>
    isVideo
        ? [
              { id: 'trim', label: kt('edTrim'), icon: 'trim' },
              { id: 'crop', label: kt('edCrop'), icon: 'crop' },
              { id: 'adjust', label: kt('edAdjust'), icon: 'tune' },
              { id: 'filters', label: kt('edFilters'), icon: 'filters' },
              { id: 'cover', label: kt('edCover'), icon: 'cover' },
          ]
        : [
              { id: 'crop', label: kt('edCrop'), icon: 'crop' },
              { id: 'adjust', label: kt('edAdjust'), icon: 'tune' },
              { id: 'filters', label: kt('edFilters'), icon: 'filters' },
              { id: 'markup', label: kt('edMarkup'), icon: 'markup' },
          ]
);
// Stash opens on Markup (its editor was about captions and censoring), the rest a tab away
if (props.startTool) {
    s.tool = props.startTool;
    if (props.startTool === 'markup') s.markup = 'text';
}
function pickTool(t: Tool) {
    if (s.tool === t) return;
    s.tool = t;
    // Markup draws at once with the pen or the highlighter; another tool: nothing chosen
    s.painting = t === 'markup' && (s.markup === 'pen' || s.markup === 'marker') ? s.markup : null;
    s.selectedId = null;
    if (t === 'cover' && videoEl.value) {
        videoEl.value.pause();
        videoEl.value.currentTime = s.video.cover ?? s.video.start;
    }
}
// Arrows move between the tabs (the tabs pattern)
function tabKey(e: KeyboardEvent) {
    const tools = TOOLS.value;
    const i = tools.findIndex((t) => t.id === s.tool);
    const next =
        e.key === 'ArrowRight'
            ? i + 1
            : e.key === 'ArrowLeft'
              ? i - 1
              : e.key === 'Home'
                ? 0
                : e.key === 'End'
                  ? tools.length - 1
                  : null;
    if (next === null) return;
    e.preventDefault();
    const t = tools[(next + tools.length) % tools.length]!;
    pickTool(t.id);
    void nextTick(() =>
        (e.currentTarget as HTMLElement | null)?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus()
    );
}
/** The chosen element's options replace Markup's while one is chosen; an art sticker keeps the sticker
 *  row instead (a tap swaps it), a glyph sticker has its own options (glyph, shape behind, colour) */
const artSticker = computed(() => s.selected?.kind === 'sticker' && Boolean(props.stickers?.art));
const showProps = computed(() => s.tool === 'markup' && s.selected !== null && !artSticker.value);
watch(artSticker, (a) => a && (s.markup = 'stickers'));
function added(kind: string) {
    // The new text's options arrive after a short fade: they take the focus themselves (ElementProps)
    if (kind === 'caption') propsRef.value?.focusText();
}
const centre = () => stageRef.value?.centre() ?? { x: s.src.w / 2, y: s.src.h / 2 };

// ---- Other media of the page ----
// The viewer's player (or a slideshow) under the editor would keep playing beside the editor's own
// video: they pause while the editor is open, and the ones that were playing go on after Cancel
// (after a save the viewer shows the new version instead).
let pausedOthers: HTMLMediaElement[] = [];
function pauseOthers() {
    pausedOthers = [...document.querySelectorAll<HTMLMediaElement>('video, audio')].filter(
        (m) => !m.paused && !dlg.value?.contains(m)
    );
    for (const m of pausedOthers) m.pause();
}
function resumeOthers() {
    for (const m of pausedOthers) if (m.isConnected) void m.play().catch(() => undefined);
    pausedOthers = [];
}
/** The editor's video stops and lets its file go, so no sound runs on after it */
function unloadVideo() {
    const v = videoEl.value;
    if (!v) return;
    v.pause();
    v.removeAttribute('src');
    v.load();
}

// ---- Open, close ----
const shown = ref(false);
let locked = false;
onMounted(async () => {
    pauseOthers();
    dlg.value?.showModal();
    lockScroll(true);
    locked = true;
    forgetColors();
    requestAnimationFrame(() => (shown.value = true));
    await load();
});
onBeforeUnmount(() => {
    if (locked) unlockScroll(true);
    locked = false;
    unloadVideo();
    setActiveStickers(null);
});
let closing = false;
/** `resume`: Cancel, the page's media that were playing go on */
function close(resume = false) {
    closing = true;
    shown.value = false;
    unloadVideo();
    if (resume) resumeOthers();
    else pausedOthers = [];
    setTimeout(
        () => {
            dlg.value?.close();
            emit('close');
        },
        reducedMotion() ? 0 : 200
    );
}
async function tryClose() {
    if (closing || saving.value) return;
    if (s.changed && !(await confirmAction(kt('edDiscardTitle'), kt('edDiscardBody'), kt('edDiscard')))) return;
    close(true);
}
/** An app's dialog open inside the editor (Stash's save sheet): its keys and Escape are its own */
const inner = () => Boolean(dlg.value?.querySelector('dialog[open]'));
function onCancel(e: Event) {
    e.preventDefault();
    if (inner()) return;
    if (s.painting === 'brush') s.painting = null;
    else if (s.selectedId !== null) s.selectedId = null;
    else void tryClose();
}
const NUDGE: Record<string, Pt> = {
    ArrowLeft: { x: -1, y: 0 },
    ArrowRight: { x: 1, y: 0 },
    ArrowUp: { x: 0, y: -1 },
    ArrowDown: { x: 0, y: 1 },
};
function onKey(e: KeyboardEvent) {
    const t = e.target as HTMLElement;
    if (t.closest('.editor dialog')) return;
    if (t.closest('input, textarea, [contenteditable]')) return;
    const mod = e.ctrlKey || e.metaKey;
    const widget = t.closest('[role="slider"], [role="tab"], [role="tablist"]');
    if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) s.redo();
        else s.undo();
    } else if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        s.redo();
    } else if (s.selected && (e.key === 'Delete' || e.key === 'Backspace') && !widget) {
        e.preventDefault();
        s.removeSelected();
    } else if (s.selected && e.key in NUDGE && !widget) {
        // The chosen element moves 1 screen pixel, 10 with Shift
        e.preventDefault();
        const step = (e.shiftKey ? 10 : 1) / (stageRef.value?.zoom() ?? 1);
        const el = s.selected;
        s.state.els = s.state.els.map((x) =>
            x.id === el.id ? { ...x, x: x.x + NUDGE[e.key]!.x * step, y: x.y + NUDGE[e.key]!.y * step } : x
        );
        s.commit();
    } else if (isVideo && e.key === ' ' && !t.closest('button, [role="slider"]')) {
        e.preventDefault();
        togglePlay();
    } else if (!mod && (e.key === '+' || e.key === '=')) stageRef.value?.zoomBy(1.25);
    else if (!mod && e.key === '-') stageRef.value?.zoomBy(0.8);
    else if (!mod && e.key === '0') stageRef.value?.fit();
}
async function startOver() {
    if (!(await confirmAction(kt('edStartOverTitle'), kt('edStartOverBody'), kt('edStartOver')))) return;
    s.startOver();
}

// ---- Saving: the app's (`save`, `actions`), with the new picture and the busy veil from here ----
const saving = ref(false);
const progress = ref('');
/** The new picture, drawn at the picture's own size (made again only after a change) */
let made: { steps: number; file: File; size: Size } | null = null;
async function picture(): Promise<{ file: File; size: Size } | null> {
    const l = loaded.value;
    if (!l) return null;
    if (made && made.steps === s.steps) return made;
    const was = saving.value;
    saving.value = true;
    s.selectedId = null;
    s.painting = null;
    progress.value = kt('edMakingPicture');
    try {
        const type = outputType(l.mime);
        const out = limitSize(outputSize(l.size, s.state.geometry));
        const blob = await exportPicture(l, s.state, out, type);
        const file = new File([blob], editedName(props.name, blob.type, kt('edUntitled')), { type: blob.type });
        made = { steps: s.steps, file, size: out };
        return made;
    } catch (e) {
        if (was) throw e;
        toastError(e);
        return null;
    } finally {
        if (!was) saving.value = false;
    }
}
async function run(work: (progress: (line: string) => void) => Promise<void>, line = kt('edSaving')) {
    if (saving.value) return;
    saving.value = true;
    s.selectedId = null;
    s.painting = null;
    progress.value = line;
    try {
        await work((l) => (progress.value = l));
    } catch (e) {
        toastError(e);
    } finally {
        saving.value = false;
    }
}
const ctx: EditorContext = {
    session: s,
    get video() {
        return videoEl.value ?? null;
    },
    picture,
    run,
    close: () => close(),
};
function save() {
    if (saving.value) return;
    emit('save', ctx);
}

const menu = computed<SaveItem[]>(() => [
    ...props.actions.map((a) => ({
        label: a.label,
        icon: a.icon,
        hint: a.hint,
        disabled: saving.value || Boolean(a.disabled?.(ctx)),
        run: () => void a.run(ctx),
    })),
    { label: kt('edStartOver'), icon: 'reset', disabled: !s.changed || saving.value, run: () => void startOver() },
]);
/**
 * What of the stage the controls lie over: the stage runs on under the sheet's rounded corners
 * (stacked) or under the side card, so a picture zoomed or panned there goes on under them and their
 * corners show it (or the black stage), never a band; the picture is fitted in the rest. Keep in step
 * with .view's overlap below (the sheet's 28 px corners, the 344 px card and its 16 px margin). On a
 * fold, the tools take the far side of the hinge, and the picture stays on its own side.
 */
const covered = computed(() => {
    const f = fold.value;
    const v = viewport.value;
    if (edgeOn.value) return { right: 0, bottom: room.value.bottom };
    if (f?.dir === 'x') return { right: Math.max(0, v.w - (f.a.x + f.a.width)), bottom: 0 };
    if (f?.dir === 'y') return { right: 0, bottom: 0 };
    return side.value ? { right: 344 + 16, bottom: 0 } : { right: 0, bottom: 28 };
});
const title = computed(() => (isVideo ? kt('edEditVideo') : kt('edEditPicture')));
const toolLabel = computed(() => TOOLS.value.find((t) => t.id === s.tool)?.label ?? '');
/** Crop, Adjust and Filters of a video: its play button sits in the top bar (Trim has its own) */
const barPlay = computed(() => isVideo && s.tool !== 'trim' && s.tool !== 'cover');

// ---- The panel's height follows its content, gliding from one tool to the next ----
// Like TabPanels: pinned while the old panel fades out, then moved to the new one's height on a
// spring with no overshoot. The stage above takes the rest, so the picture re-fits on the same glide.
const panelEl = ref<HTMLElement>();
let fromH = 0;
let glide: Animation | undefined;
function panelBeforeLeave() {
    const p = panelEl.value;
    if (!p) return;
    glide?.cancel();
    fromH = p.offsetHeight;
    p.style.height = `${fromH}px`;
}
function panelEnter() {
    const p = panelEl.value;
    if (!p) return;
    p.style.height = '';
    const to = p.offsetHeight;
    if (!fromH || Math.abs(fromH - to) < 1 || reducedMotion()) return;
    glide = animate(p, [{ height: `${fromH}px` }, { height: `${to}px` }], 'slowEffects', { fill: 'none' });
}
const rootStyle = computed(() => ({ ...darkRoles.value, ...foldVars(fold.value) }));
defineExpose({ session: s });
</script>

<template>
    <dialog
        ref="dlg"
        data-no-float
        class="editor"
        :class="{ shown, side, edge: edgeOn, 'fold-x': fold?.dir === 'x', 'fold-y': fold?.dir === 'y' }"
        :style="rootStyle"
        :aria-label="title"
        @cancel="onCancel"
        @keydown="onKey"
    >
        <header ref="barBox" class="bar">
            <button
                v-if="edgeOn"
                v-tip="kt('cancel')"
                type="button"
                class="ed-ib st glass"
                :aria-label="kt('cancel')"
                :disabled="saving"
                @click="tryClose"
            >
                <Icon name="close" />
            </button>
            <button v-else type="button" class="btn btn-text st cancel" :disabled="saving" @click="tryClose">
                {{ kt('cancel') }}
            </button>
            <!-- Always in its place (shown or not), so nothing in the bar moves when the tool changes -->
            <button
                v-if="isVideo"
                v-tip="playing ? kt('edPauseSpace') : kt('edPlaySpace')"
                type="button"
                class="ed-ib st bar-play"
                :class="{ off: !barPlay }"
                :aria-label="playing ? kt('edPause') : kt('edPlay')"
                :disabled="!s.source || saving"
                @click="togglePlay"
            >
                <Icon :name="playing ? 'pause' : 'play'" filled />
            </button>
            <span class="grow" />
            <span class="steps">
                <button
                    v-tip="kt('edUndoKeys')"
                    type="button"
                    class="ed-ib st"
                    :aria-label="kt('edUndo')"
                    :disabled="!s.canUndo || saving"
                    @click="s.undo()"
                >
                    <Icon name="undo" />
                </button>
                <button
                    v-tip="kt('edRedoKeys')"
                    type="button"
                    class="ed-ib st"
                    :aria-label="kt('edRedo')"
                    :disabled="!s.canRedo || saving"
                    @click="s.redo()"
                >
                    <Icon name="redo" />
                </button>
            </span>
            <EditorSave
                class="save"
                :label="saveLabel ?? kt('edSave')"
                :disabled="!s.source || saving || !saveReady"
                :items="menu"
                @save="save"
            />
        </header>

        <div class="view">
            <EditorStage
                ref="stageRef"
                class="stage"
                :busy="saving"
                :covered="covered"
                :style="edgeOn ? { marginTop: `${room.top}px` } : undefined"
            >
                <div v-if="failed" class="failed">
                    <Icon name="error" :size="28" />
                    <p>{{ failed }}</p>
                    <button type="button" class="btn btn-tonal st" @click="load">
                        <Icon name="reset" :size="18" /> {{ kt('edTryAgain') }}
                    </button>
                </div>
                <span v-else-if="!s.source" class="wait"><ShapeLoader contained :label="kt('loading')" /></span>
                <Transition name="fade">
                    <div v-if="saving" class="busy" role="status">
                        <ShapeLoader contained :label="kt('edSaving')" />
                        <span>{{ progress }}</span>
                    </div>
                </Transition>
            </EditorStage>
        </div>
        <video
            v-if="isVideo"
            ref="videoEl"
            class="hidden-video"
            playsinline
            preload="auto"
            @play="playing = true"
            @pause="playing = false"
            @timeupdate="onTime"
            @seeked="now = videoEl?.currentTime ?? 0"
        />

        <div v-show="edgeOn" ref="readoutEl" class="readout" :style="{ bottom: `${over.bottom + 12}px` }" />
        <div ref="dockEl" class="dock">
            <section id="ed-panel" ref="panelEl" class="panel" role="tabpanel" :aria-label="toolLabel">
                <Transition name="swap" mode="out-in" @before-leave="panelBeforeLeave" @enter="panelEnter">
                    <ElementProps v-if="showProps" :key="`p${s.selectedId}`" ref="propsRef" />
                    <CropPanel v-else-if="s.tool === 'crop'" key="crop" />
                    <AdjustPanel v-else-if="s.tool === 'adjust'" key="adjust" />
                    <FilterPanel v-else-if="s.tool === 'filters'" key="filters" />
                    <TrimPanel
                        v-else-if="s.tool === 'trim' || s.tool === 'cover'"
                        :key="s.tool"
                        :tool="s.tool"
                        :video="videoEl ?? null"
                        :now="now"
                        :playing="playing"
                        :busy="!s.source || saving"
                        @play="togglePlay"
                    />
                    <MarkupPanel v-else-if="s.tool === 'markup'" key="markup" :centre="centre" @added="added" />
                </Transition>
            </section>
            <nav ref="tabsEl" class="tabs" role="tablist" :aria-label="kt('edTools')" @keydown="tabKey">
                <span v-if="edgeOn" ref="pillEl" class="glider" aria-hidden="true" />
                <button
                    v-for="t in TOOLS"
                    :key="t.id"
                    type="button"
                    role="tab"
                    class="tab st"
                    :class="{ on: s.tool === t.id }"
                    :aria-selected="s.tool === t.id"
                    aria-controls="ed-panel"
                    :aria-label="edgeOn ? t.label : undefined"
                    :tabindex="s.tool === t.id ? 0 : -1"
                    :disabled="!s.source || saving"
                    @click="pickTool(t.id)"
                >
                    <Icon :name="t.icon" :filled="s.tool === t.id" />
                    <span>{{ t.label }}</span>
                </button>
            </nav>
        </div>
        <!-- The app's own dialogs over the editor (Stash's save sheet, Send to) -->
        <slot />
    </dialog>
</template>

<style scoped>
/* Immersive on every screen: the whole viewport, on the viewer's black stage, in the dark roles.
   The controls on a solid surface (--sc), the picture alone on the black.
   Stacked: bar / picture / dock (one sheet: the panel at its content's height, then the tabs).
   Side: bar over both, the picture on the left, a 344 px card on the right (tabs, then the panel),
   from the top and as tall as its content. */
.editor {
    position: fixed;
    inset: 0;
    box-sizing: border-box;
    width: auto;
    height: auto;
    max-width: none;
    max-height: none;
    margin: 0;
    padding: 0;
    border: none;
    background: var(--stage);
    color: var(--on-surface);
    display: none;
    grid-template-rows: auto minmax(0, 1fr) auto;
    grid-template-columns: minmax(0, 1fr);
    grid-template-areas: 'bar' 'view' 'dock';
    overflow: hidden;
    overscroll-behavior: contain;
    opacity: 0;
    translate: 0 32px;
    transition:
        opacity 0.2s var(--ease),
        translate 0.2s var(--ease);
}
.editor[open] {
    display: grid;
}
.editor.shown {
    opacity: 1;
    translate: 0 0;
    transition:
        opacity 0.32s var(--ease-decel),
        translate 0.32s var(--ease-decel);
}
.editor::backdrop {
    background: var(--stage);
}
.editor.side {
    grid-template-rows: auto minmax(0, 1fr);
    grid-template-columns: minmax(0, 1fr) 344px;
    grid-template-areas: 'bar bar' 'view dock';
}
.bar {
    grid-area: bar;
    display: flex;
    align-items: center;
    gap: 0;
    height: 64px;
    padding: 0 12px 0 4px;
    padding-top: env(safe-area-inset-top);
    box-sizing: content-box;
}
.bar > * {
    flex-shrink: 0;
}
.bar > .grow {
    flex-shrink: 1;
}
.cancel {
    height: 48px;
    padding: 0 12px;
    border-radius: 24px;
}
.save {
    margin-left: 8px;
}
/* A narrow phone: Cancel, a video's play button, Undo, Redo and Save still fit on one line */
@media (max-width: 380px) {
    .bar .ed-ib {
        width: 40px;
    }
}
/* The stage runs on under the controls (see `covered`): under the sheet's rounded top corners on a
   phone, under the side card's column on a wide screen */
.view {
    grid-area: view;
    margin-bottom: -28px;
    display: flex;
    flex-direction: column;
    min-height: 0;
    min-width: 0;
}
.stage {
    flex: 1;
    min-height: 0;
}
/* A video's play button in the bar while Crop, Adjust or Filters is open (Trim has its own) */
.bar-play {
    transition:
        opacity 0.2s var(--ease),
        scale 0.2s var(--ease);
}
.bar-play.off {
    opacity: 0;
    scale: 0.8;
    visibility: hidden;
    transition:
        opacity 0.2s var(--ease),
        scale 0.2s var(--ease),
        visibility 0s 0.2s;
}
.wait,
.failed {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
}
.failed {
    inset: 50% 16px auto;
    translate: 0 -50%;
    max-width: 360px;
    margin: 0 auto;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 12px;
    padding: 24px 22px;
    border-radius: 20px;
    background: var(--sc);
    text-align: center;
}
.failed :deep(.ms) {
    color: var(--error);
}
.failed p {
    margin: 0;
}
.busy {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 14px;
    background: color-mix(in srgb, var(--stage) 70%, transparent);
    color: var(--on-surface);
}
.busy span {
    padding: 6px 14px;
    border-radius: 12px;
    background: var(--sc);
    font-variant-numeric: tabular-nums;
}
.hidden-video {
    position: absolute;
    width: 1px;
    height: 1px;
    opacity: 0;
    pointer-events: none;
}
.dock {
    grid-area: dock;
    /* over the stage's part that runs under it */
    position: relative;
    z-index: 1;
    display: flex;
    flex-direction: column;
    min-height: 0;
    background: var(--sc);
    border-radius: 28px 28px 0 0;
}
/* The panel is as tall as the open tool needs (it glides to the next one's height); a very short
   screen scrolls it rather than squeezing the picture away. 16 px between its last row and the tabs
   (12 here, 4 in the tabs), like the side card's 16 px between the tabs and the panel. */
.panel {
    flex: none;
    box-sizing: border-box;
    max-height: 45vh;
    padding: 16px 16px 12px;
    overflow-x: hidden;
    overflow-y: auto;
    overscroll-behavior: contain;
}
.tabs {
    flex: none;
    display: flex;
    justify-content: center;
    gap: 4px;
    padding: 4px 16px max(12px, env(safe-area-inset-bottom));
}
.side .view {
    grid-column: 1 / -1;
    margin-bottom: 0;
}
/* Side: a card in the corner, from the top, as tall as its content */
.side .dock {
    align-self: start;
    max-height: calc(100% - 16px);
    margin: 0 16px 16px 0;
    border-radius: 28px;
    overflow: hidden;
}
.side .tabs {
    order: -1;
    padding: 12px 12px 0;
}
.side .panel {
    flex: 0 1 auto;
    max-height: none;
    min-height: 0;
    padding: 16px 20px 20px;
}
/* A fold with the hinge upright (lib/fold.ts): the picture on the first side, the card on the second,
   16 px from the hinge's far edge; nothing on the hinge */
.editor.fold-x {
    grid-template-columns: var(--fold-a) minmax(0, 1fr);
}
.fold-x .dock {
    margin-left: calc(var(--fold-b) - var(--fold-a) + 16px);
}
/* A fold with the hinge across (tabletop): the picture above it, the tools filling the lower side */
.fold-y .view {
    margin-bottom: 0;
}
.fold-y .dock {
    box-sizing: border-box;
    height: calc(100dvh - var(--fold-a));
    padding-top: calc(var(--fold-b) - var(--fold-a));
    border-radius: 0;
}
.fold-y .panel {
    flex: 1 1 auto;
    max-height: none;
}
/* One selected style: the whole tab in --secc, its icon filled */
.tab {
    flex: 1 1 0;
    max-width: 88px;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 2px;
    height: 56px;
    padding: 0 4px;
    border: none;
    border-radius: 16px;
    background: transparent;
    color: var(--on-sv);
    font: inherit;
    font-size: 12px;
    font-weight: 500;
    white-space: nowrap;
    cursor: pointer;
    transition:
        background 0.2s var(--ease),
        color 0.2s var(--ease);
}
.tab.on {
    background: var(--secc);
    color: var(--on-secc);
    font-weight: 600;
}
.tab:disabled {
    opacity: 0.38;
    cursor: default;
}
.steps {
    display: flex;
}
/* ---- Edge to edge (`edge`, stacked) ----
   The picture over the whole screen, under round buttons at the top and one floating card of tools,
   16 px from the edges; a dial's number stands large over the picture. */
.editor.edge {
    grid-template-rows: auto minmax(0, 1fr) auto;
    grid-template-areas: 'bar' '.' 'dock';
}
.edge .view {
    grid-area: 1 / 1 / -1 / -1;
    margin: 0;
}
/* Its top edge follows the bar: a picture zoomed past it still shows, under the bar */
.edge .stage {
    overflow: visible;
}
.edge .bar {
    position: relative;
    z-index: 2;
    gap: 8px;
    height: 44px;
    padding: calc(12px + env(safe-area-inset-top)) 12px 0;
    pointer-events: none;
}
.edge .bar > :not(.grow) {
    pointer-events: auto;
}
.edge .bar .ed-ib {
    width: 44px;
    height: 44px;
    border-radius: 22px;
}
.edge .glass,
.edge .steps,
.edge .bar-play,
.edge .dock {
    background: color-mix(in srgb, var(--sc) 84%, transparent);
}
.edge .steps {
    border-radius: 22px;
}
.edge .save {
    margin-left: 0;
}
.edge .save :deep(.main),
.edge .save :deep(.more) {
    height: 44px;
}
.edge .save :deep(.main) {
    border-radius: 22px 6px 6px 22px;
}
.edge .save :deep(.more) {
    border-radius: 6px 22px 22px 6px;
}
.edge .save :deep(.more.open) {
    border-radius: 22px;
}
.readout {
    position: absolute;
    z-index: 1;
    left: 16px;
    right: 16px;
    height: 0;
    pointer-events: none;
}
.edge .dock {
    width: calc(100% - 32px);
    max-width: 480px;
    margin: 0 auto max(16px, calc(env(safe-area-inset-bottom) + 8px));
    border-radius: 34px;
    overflow: hidden;
}
.edge .panel {
    padding: 12px 16px 8px;
}
.edge .tabs {
    position: relative;
    justify-content: space-between;
    margin: 0 16px;
    padding: 10px 0;
    border-top: 1px solid color-mix(in srgb, var(--on-surface) 14%, transparent);
}
.glider {
    position: absolute;
    inset: 0;
    background: var(--primary);
    pointer-events: none;
}
.edge .tab {
    position: relative;
    flex: none;
    flex-direction: row;
    gap: 0;
    min-width: 52px;
    max-width: none;
    height: 48px;
    padding: 0;
    border-radius: 24px;
    color: var(--on-surface);
    font-size: 14px;
}
.edge .tab.on {
    gap: 8px;
    padding: 0 22px 0 18px;
    background: none;
    color: var(--on-primary);
}
.edge .tab > span {
    display: none;
}
.edge .tab.on > span {
    display: inline;
    animation: tab-in 0.25s var(--ease) both;
}
@keyframes tab-in {
    from {
        opacity: 0;
    }
}
.swap-enter-active {
    transition:
        opacity 0.2s var(--ease-decel),
        translate 0.24s var(--ease-decel);
}
.swap-leave-active {
    transition: opacity 0.12s var(--ease);
}
.swap-enter-from {
    opacity: 0;
    translate: 0 6px;
}
.swap-leave-to {
    opacity: 0;
}
.fade-enter-active,
.fade-leave-active {
    transition: opacity 0.2s var(--ease);
}
.fade-enter-from,
.fade-leave-to {
    opacity: 0;
}
</style>
