// MediaViewer's posts of several pictures (`groupAt` / `peekAt`): the position inside the current
// post for the dots, and the edge hint's state. The hint is this device's only: the index (what an
// app's sharing mirrors) changes only when a step really moves. The steps: lib/viewerGroups.ts.
import { computed, onBeforeUnmount, ref, watch, type Ref } from 'vue';
import { HINT_MS, groupOf, step, type GroupAt, type Hint, type Step, type ViewerPeek } from './viewerGroups';

export interface GroupOptions {
    groupAt?: GroupAt;
    peekAt?: (index: number) => ViewerPeek | null;
    total: number;
}

export function useViewerGroups(index: Ref<number | null>, opts: () => GroupOptions) {
    const hint = ref<Hint>(null);
    /** A drag towards the hint, 0 to 1 (null: not dragging towards it) */
    const pull = ref<number | null>(null);
    /** The edge the hint is on (kept while it slides out) */
    const side = ref<1 | -1>(1);
    let timer: ReturnType<typeof setTimeout> | undefined;

    const on = computed(() => Boolean(opts().groupAt));
    const position = computed(() => {
        const i = index.value;
        const g = opts().groupAt;
        if (i === null || !g) return null;
        const p = groupOf(i, g);
        return { at: i - p.start, count: p.count };
    });
    const peek = computed(() => {
        const i = index.value;
        return i === null ? null : (opts().peekAt?.(i + side.value) ?? null);
    });

    /** What a step from the current item does (always a plain move without groups). */
    function decide(dir: 1 | -1, axis: 'x' | 'y'): Step {
        const i = index.value;
        const g = opts().groupAt;
        if (i === null) return { kind: 'none' };
        if (!g) return { kind: 'move', to: i + dir };
        return step({ index: i, total: opts().total, groupAt: g, dir, axis, hint: hint.value, now: performance.now() });
    }
    function showHint(dir: 1 | -1) {
        side.value = dir;
        pull.value = null;
        hint.value = { dir, until: performance.now() + HINT_MS };
        clearTimeout(timer);
        timer = setTimeout(() => (hint.value = null), HINT_MS);
    }
    function setPull(dir: 1 | -1, k: number | null) {
        if (k !== null) side.value = dir;
        pull.value = k;
    }
    /** A drag begins while the hint shows: it lasts until the finger lifts */
    function keepHint() {
        if (!hint.value) return;
        clearTimeout(timer);
        hint.value = { dir: hint.value.dir, until: Infinity };
    }
    /** The finger lifted: the hint's time runs again (the step deciding right after still counts it) */
    function letGoHint() {
        if (hint.value?.until === Infinity) showHint(hint.value.dir);
    }
    function clear() {
        clearTimeout(timer);
        hint.value = null;
        pull.value = null;
    }
    watch(index, clear);
    onBeforeUnmount(() => clearTimeout(timer));

    return { on, hint, pull, side, position, peek, decide, showHint, setPull, keepHint, letGoHint, clear };
}
