// Where a floating bubble may sit (the upload bubble): pure numbers, so they're tested without a
// browser. It keeps a side (left or right) and a height (a share of the screen, so a rotation or a
// resize keeps it about where it was); `y: null` is its default height, the lowest it may go. It
// keeps the FAB's margins from the edges (16 px on a phone, 24 px on a computer: the two line up on
// the right), clear of the rail (computer) and the bottom bar (phone), and on the right it stays
// above the page's floating action button.

export type Side = 'left' | 'right';
export interface BubblePos {
    side: Side;
    /** centre's height as a share of the screen; null: as low as it may go */
    y: number | null;
}
export interface Bounds {
    left: number;
    right: number;
    top: number;
    /** lowest top on the left side */
    bottom: number;
    /** lowest top on the right side (above the FAB when there is one) */
    bottomRight: number;
}
export interface Screen {
    vw: number;
    vh: number;
    /** the bubble's diameter */
    size: number;
    /** ≤ 760 px: the bottom bar instead of the rail */
    phone: boolean;
    /** on the page (not in a dialog nor full screen): the rail, the bar and the FAB are there */
    onPage: boolean;
    /** the page shows its floating action button (M3Fab) */
    fab: boolean;
    /** env(safe-area-inset-bottom) */
    inset?: number;
    /** where the FAB's top really is, when measured (it may rise above a docked bar: Cadence's player) */
    fabTop?: number | null;
    /** the top of what runs along the bottom over the page (BubbleOptions.floor): never below it */
    floor?: number | null;
}

/** Its margin from the screen's edges: the FAB's (design.md §5) */
export const edgeOf = (phone: boolean) => (phone ? 16 : 24);
export const RAIL = 96;
export const BAR = 64;
// M3Fab: 56 px high, 24 px from the bottom (16 px above the bar on a phone), 16 px between them
const FAB = 56;
const FAB_GAP = 16;

export function bubbleBounds(s: Screen): Bounds {
    const inset = s.inset ?? 0;
    const rail = !s.phone && s.onPage;
    const bar = s.phone && s.onPage;
    const edge = edgeOf(s.phone);
    const top = edge;
    let bottom = Math.max(top, s.vh - inset - edge - s.size - (bar ? BAR : 0));
    if (s.onPage && s.floor) bottom = Math.max(top, Math.min(bottom, s.floor - FAB_GAP - s.size));
    let bottomRight = bottom;
    if (s.fab && s.onPage) {
        const fabTop = s.fabTop ?? s.vh - edge - FAB - (s.phone ? inset + BAR : 0);
        bottomRight = Math.max(top, Math.min(bottom, fabTop - FAB_GAP - s.size));
    }
    return {
        left: edge + (rail ? RAIL : 0),
        right: Math.max(edge, s.vw - edge - s.size),
        top,
        bottom,
        bottomRight,
    };
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const lowest = (b: Bounds, side: Side) => (side === 'right' ? b.bottomRight : b.bottom);

/** Its top-left corner on the screen. */
export function placeOf(p: BubblePos, b: Bounds, s: Pick<Screen, 'vh' | 'size'>): { x: number; y: number } {
    const low = lowest(b, p.side);
    return {
        x: p.side === 'left' ? b.left : b.right,
        y: p.y === null ? low : clamp(Math.round(p.y * s.vh - s.size / 2), b.top, low),
    };
}

/** Let go at (x, y) (its top-left corner): the side nearest its centre, the height it was dropped at. */
export function settle(at: { x: number; y: number }, b: Bounds, s: Pick<Screen, 'vw' | 'vh' | 'size'>): BubblePos {
    const side: Side = at.x + s.size / 2 < s.vw / 2 ? 'left' : 'right';
    const y = clamp(at.y, b.top, lowest(b, side));
    return { side, y: (y + s.size / 2) / s.vh };
}

/** What was kept on the device, checked (anything else: the default spot). */
export function readPos(raw: string | null, initial: BubblePos = { side: 'right', y: null }): BubblePos {
    try {
        const p = JSON.parse(raw ?? '') as { side?: unknown; y?: unknown };
        if ((p.side === 'left' || p.side === 'right') && typeof p.y === 'number' && p.y >= 0 && p.y <= 1)
            return { side: p.side, y: p.y };
    } catch {
        // nothing kept, or not ours
    }
    return { ...initial };
}

/** The panel opens towards the middle of the screen, from the bubble's corner. */
export function panelSide(at: { x: number; y: number }, s: Pick<Screen, 'vw' | 'vh' | 'size'>) {
    return { below: at.y + s.size / 2 < s.vh / 2, right: at.x + s.size / 2 > s.vw / 2 };
}
