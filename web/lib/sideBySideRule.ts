// The side-by-side decision (lib/sideBySide.ts keeps the choice and the viewport), pure for its tests.
import type { Fold } from './fold';

export type SideBySide = 'auto' | 'always' | 'never';
export const SIDE_BY_SIDE: readonly SideBySide[] = ['auto', 'always', 'never'];

/** Narrower than this, nothing goes side by side */
export const SIDE_MIN_WIDTH = 600;
/** From this share of width over height, a screen isn't tall and narrow (an open foldable is ≈ 0.83) */
export const SIDE_MIN_ASPECT = 0.8;
/** "Never" still goes side by side from here */
export const SIDE_DESKTOP = 1100;

/** The decision itself, pure: `wide` is the layout's desktop width. */
export function decideSide(c: SideBySide, w: number, h: number, wide: number, fold: Fold | null): boolean {
    if (w < SIDE_MIN_WIDTH) return false;
    if (c === 'always') return true;
    if (c === 'never') return w >= Math.max(wide, SIDE_DESKTOP);
    if (fold?.dir === 'x') return true;
    if (fold?.dir === 'y') return false;
    return w >= wide || w / Math.max(1, h) >= SIDE_MIN_ASPECT;
}
