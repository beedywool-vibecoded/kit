// The editor's picture moving to a new orientation (a turn, a flip, straightening, undo): plain maths
// for EditorStage. The canvas is drawn once in its new orientation, then shown where the old one was
// with CSS `translate`, `rotate` and `scale` (compositor only, no new draw per frame) and let go to
// none on a spring, so it ends exactly where the static layout puts it.
import { cropOf, frameMatrix, invert, multiply, apply, type Geometry, type Mat, type Size } from './editorGeometry.ts';

export interface Pt {
    x: number;
    y: number;
}
export interface ViewAt {
    k: number;
    ox: number;
    oy: number;
}
/** CSS translate (px), rotate (degrees) and scale about a pivot. */
export interface Pose {
    x: number;
    y: number;
    rot: number;
    sx: number;
    sy: number;
}
export const STILL: Pose = { x: 0, y: 0, rot: 0, sx: 1, sy: 1 };
const RAD = Math.PI / 180;

/** Source pixels → stage pixels: a geometry shown in a view (the shown part's top left at the offset). */
export function screenMatrix(src: Size, g: Geometry, v: ViewAt): Mat {
    const r = cropOf(src, g);
    return multiply([v.k, 0, 0, v.k, v.ox - r.x * v.k, v.oy - r.y * v.k], frameMatrix(src, g));
}

/** What moves a point drawn in `to`'s place to where `from` showed it (stage pixels). */
export const between = (from: Mat, to: Mat): Mat => multiply(from, invert(to));

/**
 * The pose doing what a similarity `m` does, about `pivot`. A mirror becomes a negative scale on the
 * axis that leaves the least turn (a flip sideways squeezes sideways, not half a turn and upside down).
 */
export function poseOf(m: Mat, pivot: Pt): Pose {
    const det = m[0] * m[3] - m[1] * m[2];
    const s = Math.sqrt(Math.abs(det)) || 1;
    let rot = Math.atan2(m[1], m[0]);
    let sx = s;
    let sy = s;
    if (det < 0) {
        // R(a)·diag(-s, s) or R(b)·diag(s, -s)
        const a = Math.atan2(-m[1], -m[0]);
        if (Math.abs(a) <= Math.abs(rot)) {
            rot = a;
            sx = -s;
        } else sy = -s;
    }
    const p = apply(m, pivot);
    return { x: p.x - pivot.x, y: p.y - pivot.y, rot: rot / RAD, sx, sy };
}

/** The matrix of a pose about `pivot` (stage pixels in, stage pixels out). */
export function matOf(p: Pose, pivot: Pt): Mat {
    const c = Math.cos(p.rot * RAD);
    const s = Math.sin(p.rot * RAD);
    const l: Mat = [c * p.sx, s * p.sx, -s * p.sy, c * p.sy, 0, 0];
    const q = apply(l, pivot);
    return [l[0], l[1], l[2], l[3], pivot.x + p.x - q.x, pivot.y + p.y - q.y];
}

/** A pose as the CSS individual transform properties. */
export const css = (p: Pose): Keyframe => ({
    translate: `${p.x}px ${p.y}px`,
    rotate: `${p.rot}deg`,
    scale: `${p.sx} ${p.sy}`,
});

const nums = (v: string) => (v.match(/-?[\d.]+(?:e-?\d+)?/g) ?? []).map(Number);
/** The pose an element shows now (its computed translate, rotate and scale, mid-animation too). */
export function poseFromStyle(cs: { translate: string; rotate: string; scale: string }): Pose {
    const t = cs.translate && cs.translate !== 'none' ? nums(cs.translate) : [];
    // "12deg", "z 12deg" or "0 0 1 12deg": the angle is the last number
    const r = cs.rotate && cs.rotate !== 'none' ? nums(cs.rotate) : [];
    const sc = cs.scale && cs.scale !== 'none' ? nums(cs.scale) : [];
    return {
        x: t[0] ?? 0,
        y: t[1] ?? 0,
        rot: r.length ? r[r.length - 1]! : 0,
        sx: sc[0] ?? 1,
        sy: sc[1] ?? sc[0] ?? 1,
    };
}
