// One editing session, shared by the editor's parts (provide / inject): the picture or video being
// edited, the edit itself (geometry, colour, elements: lib/editorModel.ts EditState), its undo
// history, the chosen element, the tool open, and the last styles used (kept on this device).
// Every finished change is one undo step (`commit`), whichever tool made it.
import { computed, inject, provide, reactive, ref, shallowRef, watch, type InjectionKey } from 'vue';
import { flip as flipG, straighten, turn as turnG, type Geometry, type Size } from './editorGeometry';
import { cleanLook, type Look } from './editorColor';
import {
    freshState,
    mapElements,
    nextId,
    readPrefs,
    reorder,
    without,
    UndoStack,
    type EditState,
    type El,
    type EditorPrefs,
    type Order,
} from './editorModel';
import { NO_GEOMETRY } from './editorGeometry';
import { kitApp } from './kitConfig';
import { allStickers, type StickerSet } from './editorStickers';

/** The tabs: Crop, Adjust, Filters, Markup for a photo; Trim, Crop, Adjust, Filters, Cover for a video */
export type Tool = 'crop' | 'adjust' | 'filters' | 'markup' | 'trim' | 'cover';
/** What Markup adds: a pen or highlighter line, text, a sticker, a censor */
export type Markup = 'pen' | 'marker' | 'text' | 'stickers' | 'censor';
export type Painting = 'pen' | 'marker' | 'brush';

// `<app id>.editor`, read when an editor opens (the app's id is set at install)
const prefsKey = () => `${kitApp().id}.editor`;
function loadPrefs(stickers: StickerSet | null): EditorPrefs {
    let p: EditorPrefs;
    try {
        p = readPrefs(JSON.parse(localStorage.getItem(prefsKey()) ?? 'null'));
    } catch {
        p = readPrefs(null);
    }
    // A sticker the set no longer holds (or none yet): its first
    const ids = allStickers(stickers).map((c) => c.id);
    if (!ids.includes(p.sticker)) p.sticker = ids[0] ?? '';
    return p;
}

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/** `stickers`: the app's set (lib/editorStickers.ts), or none (no Stickers in Markup) */
export function createSession(kind: 'image' | 'video', stickers: StickerSet | null = null) {
    const src = ref<Size>({ w: 1, h: 1 });
    const state = reactive<EditState>(freshState({ ...NO_GEOMETRY }));
    const steps = ref(0);
    const tool = ref<Tool>(kind === 'image' ? 'crop' : 'trim');
    const selectedId = ref<number | null>(null);
    /** the crop's ratio choice (lib/editorGeometry.ts RATIOS ids) */
    const ratioId = ref('free');
    /** Markup's choice, kept while other tabs are open */
    const markup = ref<Markup>('pen');
    /** Adjust's setting under the dial, kept while other tabs are open */
    const adjustKey = ref<keyof Look['adjust']>('brightness');
    /** drawing with the pen, the highlighter or the blur brush, instead of choosing elements */
    const painting = ref<Painting | null>(null);
    /** a dial being dragged or wheeled: the picture follows it live, with no settling motion */
    const scrubbing = ref(false);
    const prefs = reactive(loadPrefs(stickers));
    watch(
        prefs,
        (p) => {
            try {
                localStorage.setItem(prefsKey(), JSON.stringify(p));
            } catch {
                // private window: the defaults come back next time
            }
        },
        { deep: true }
    );
    // Video only: the cut, the sound and the cover frame (seconds in the original), part of undo too
    const video = reactive({ duration: 0, start: 0, end: 0, mute: false, cover: null as number | null });
    const source = shallowRef<CanvasImageSource | null>(null);

    const snapshot = () => clone({ ...state, video: { ...video } }) as EditState & { video: typeof video };
    const undoStack = new UndoStack(snapshot());

    function restore(s: EditState & { video?: typeof video }) {
        state.geometry = clone(s.geometry);
        state.look = clone(s.look);
        state.els = clone(s.els);
        if (s.video) Object.assign(video, s.video);
        if (selectedId.value !== null && !state.els.some((e) => e.id === selectedId.value)) selectedId.value = null;
        steps.value++;
    }
    /** One undo step: everything as it is now */
    function commit() {
        if (undoStack.push(snapshot())) steps.value++;
    }
    const undo = () => {
        const s = undoStack.undo();
        if (s) restore(s);
    };
    const redo = () => {
        const s = undoStack.redo();
        if (s) restore(s);
    };
    /** Starting again from what was loaded (the first state) */
    function startOver() {
        const first = undoStack.past[0] ?? undoStack.present;
        restore(first);
        commit();
    }
    const canUndo = computed(() => (steps.value, undoStack.canUndo));
    const canRedo = computed(() => (steps.value, undoStack.canRedo));
    const changed = computed(
        () => (
            steps.value,
            JSON.stringify(undoStack.present) !== JSON.stringify(undoStack.past[0] ?? undoStack.present)
        )
    );

    /** A change of the frame (turn, flip, straighten): the elements follow the picture. */
    function setGeometry(next: Geometry, step = true) {
        state.els = mapElements(state.els, src.value, state.geometry, next);
        state.geometry = next;
        if (step) commit();
    }
    const turn = (dir: 1 | -1) => setGeometry(turnG(src.value, state.geometry, dir));
    const flip = (axis: 'h' | 'v') => setGeometry(flipG(src.value, state.geometry, axis));
    const setAngle = (a: number, step = false) => setGeometry(straighten(state.geometry, a), step);
    const setLook = (l: Look, step = true) => {
        state.look = cleanLook(l);
        if (step) commit();
    };

    const selected = computed<El | null>(() => state.els.find((e) => e.id === selectedId.value) ?? null);
    // The chosen element's own actions (its floating bar, the Delete key)
    function removeSelected() {
        if (selectedId.value === null) return;
        state.els = without(state.els, selectedId.value);
        selectedId.value = null;
        commit();
    }
    function duplicateSelected() {
        const e = selected.value;
        if (!e) return;
        const off = Math.min(src.value.w, src.value.h) * 0.04;
        const c = { ...clone(e), id: nextId(state.els), x: e.x + off, y: e.y + off } as El;
        state.els = [...state.els, c];
        selectedId.value = c.id;
        commit();
    }
    function orderSelected(to: Order) {
        if (selectedId.value === null) return;
        state.els = reorder(state.els, selectedId.value, to);
        commit();
    }
    const atFront = computed(() => state.els[state.els.length - 1]?.id === selectedId.value);
    const atBack = computed(() => state.els[0]?.id === selectedId.value);

    /** Called once the picture or video is known: its size, the first undo state. */
    function begin(size: Size, duration = 0) {
        src.value = size;
        if (kind === 'video') Object.assign(video, { duration, start: 0, end: duration, mute: false, cover: null });
        undoStack.past = [];
        undoStack.future = [];
        undoStack.present = snapshot();
        steps.value++;
    }

    return reactive({
        kind,
        src,
        state,
        video,
        source,
        tool,
        selectedId,
        ratioId,
        selected,
        markup,
        adjustKey,
        painting,
        scrubbing,
        prefs,
        stickers,
        steps,
        commit,
        undo,
        redo,
        startOver,
        canUndo,
        canRedo,
        changed,
        setGeometry,
        turn,
        flip,
        setAngle,
        setLook,
        removeSelected,
        duplicateSelected,
        orderSelected,
        atFront,
        atBack,
        begin,
    });
}
export type Session = ReturnType<typeof createSession>;

const KEY: InjectionKey<Session> = Symbol('editor');
export const provideSession = (s: Session) => provide(KEY, s);
export function useSession(): Session {
    const s = inject(KEY);
    if (!s) throw new Error('No editing session.');
    return s;
}
