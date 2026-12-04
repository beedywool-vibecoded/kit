// The viewer's swipe: what a drag means once the finger lifts, and how the picture follows the
// finger past the first or last item (it resists, like a rubber band).

export type SwipeResult = 'next' | 'prev' | 'close' | 'stay';

/** Which way a drag goes, once it has moved enough to tell (null: not yet). */
export function swipeAxis(dx: number, dy: number, slop = 10): 'x' | 'y' | null {
    if (Math.hypot(dx, dy) < slop) return null;
    return Math.abs(dx) >= Math.abs(dy) ? 'x' : 'y';
}

/** How far the track moves for a drag of `dx` past an end: less and less the further it goes. */
export function rubberBand(dx: number, width: number, k = 0.55): number {
    if (!width) return 0;
    const s = Math.sign(dx);
    const d = Math.abs(dx);
    return s * ((d * width * k) / (width + k * d));
}

export interface SwipeInput {
    axis: 'x' | 'y' | null;
    dx: number;
    dy: number;
    /** speed at release, px/ms (positive: right or down) */
    vx: number;
    vy: number;
    width: number;
    height: number;
    hasPrev: boolean;
    hasNext: boolean;
}

/** What a finished drag does: a quarter of the width or a flick moves on, a pull down closes. */
export function swipeDecision(s: SwipeInput): SwipeResult {
    if (s.axis === 'x') {
        const far = Math.abs(s.dx) > s.width * 0.25;
        const flick = Math.abs(s.vx) > 0.45 && Math.abs(s.dx) > 24 && Math.sign(s.vx) === Math.sign(s.dx);
        if (!far && !flick) return 'stay';
        if (s.dx < 0 && s.hasNext) return 'next';
        if (s.dx > 0 && s.hasPrev) return 'prev';
        return 'stay';
    }
    if (s.axis === 'y' && s.dy > 0) {
        if (s.dy > Math.min(140, s.height * 0.18) || (s.vy > 0.6 && s.dy > 40)) return 'close';
    }
    return 'stay';
}
