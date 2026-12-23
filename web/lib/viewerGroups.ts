// MediaViewer's posts of several pictures (`groupAt`, Stash's Reddit galleries): the pictures of every
// post follow each other in one list. Sideways moves inside the post; at its last (first) picture the
// first step only shows a hint naming the next (previous) post, a second one within the hint's time
// goes on. The keys up and down jump from post to post. Pure: lib/useViewerGroups.ts keeps the state.

/** How long the "Next post" hint stays, and a second step counts as confirming it (ms). */
export const HINT_MS = 1200;

/** The pictures of one post in the viewer's list: where they start and how many. */
export interface ViewerGroup {
    start: number;
    count: number;
}
/** The post the edge hint names: its title and a small picture. */
export interface ViewerPeek {
    title: string;
    thumb?: string;
}
export type GroupAt = (index: number) => ViewerGroup | null;
export type Hint = { dir: 1 | -1; until: number } | null;
export type Step = { kind: 'move'; to: number } | { kind: 'hint'; dir: 1 | -1 } | { kind: 'none' };

/** The post holding `index` (a lone item is a post of one). */
export function groupOf(index: number, groupAt: GroupAt): ViewerGroup {
    const g = groupAt(index);
    return g && g.count > 0 && index >= g.start && index < g.start + g.count ? g : { start: index, count: 1 };
}

export interface StepInput {
    index: number;
    /** items in the list */
    total: number;
    groupAt: GroupAt;
    dir: 1 | -1;
    /** x: sideways (arrows, swipe left or right), y: the keys up and down (from post to post) */
    axis: 'x' | 'y';
    hint: Hint;
    now: number;
}

/** What one step does: move to an item, show the edge hint first, or nothing (an end). */
export function step(s: StepInput): Step {
    const g = groupOf(s.index, s.groupAt);
    if (s.axis === 'y') {
        if (s.dir > 0) {
            const to = g.start + g.count;
            return to < s.total ? { kind: 'move', to } : { kind: 'none' };
        }
        // Up: the previous post from its first picture
        return g.start > 0 ? { kind: 'move', to: groupOf(g.start - 1, s.groupAt).start } : { kind: 'none' };
    }
    const to = s.index + s.dir;
    if (to < 0 || to >= s.total) return { kind: 'none' };
    const inside = to >= g.start && to < g.start + g.count;
    // Leaving a post of one picture is the usual flow: no hint
    if (inside || g.count < 2) return { kind: 'move', to };
    const confirmed = s.hint !== null && s.hint.dir === s.dir && s.now < s.hint.until;
    return confirmed ? { kind: 'move', to } : { kind: 'hint', dir: s.dir };
}
