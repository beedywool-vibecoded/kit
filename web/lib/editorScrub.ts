// The editor's scrubbers as plain maths (tested without a browser): the ruler dial under Adjust, Crop's
// straighten and Filters' strength (EditorDial.vue), and the video's filmstrip (EditorFilmstrip.vue).

const snapTo = (v: number, min: number, step: number) => Number((Math.round((v - min) / step) * step + min).toFixed(4));
export const clampTo = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

/** Pixels between two small ticks of a dial */
export const TICK_PX = 8;
/** A long tick every this many small ones */
export const MAJOR_EVERY = 5;

/** A round tick size (1, 2 or 5 times a power of ten) giving about `ticks` ticks over the range. */
export function niceTick(min: number, max: number, ticks = 60): number {
    const raw = Math.max(1e-9, (max - min) / ticks);
    const p = 10 ** Math.floor(Math.log10(raw));
    const n = raw / p;
    return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p;
}

/** A dial's scale: units per pixel, and the whole ruler's width in pixels. */
export function dialScale(min: number, max: number, tick: number): { unitsPerPx: number; width: number } {
    const unitsPerPx = tick / TICK_PX;
    return { unitsPerPx, width: (max - min) / unitsPerPx };
}

/** The value after dragging the ruler by `dx` pixels from `from` (the ruler moves under a fixed
 *  needle: dragging it left brings larger values under the needle). */
export function dragDial(from: number, dx: number, unitsPerPx: number, min: number, max: number, step: number): number {
    return clampTo(snapTo(from - dx * unitsPerPx, min, step), min, max);
}

/** A value stepped by the keyboard (arrows by `step`, Page keys by a tenth, Home and End). */
export function keyDial(v: number, key: string, min: number, max: number, step: number): number | null {
    const big = Math.max(step, (max - min) / 10);
    const by: Record<string, number> = {
        ArrowRight: step,
        ArrowUp: step,
        ArrowLeft: -step,
        ArrowDown: -step,
        PageUp: big,
        PageDown: -big,
    };
    if (key in by) return clampTo(snapTo(v + by[key]!, min, step), min, max);
    if (key === 'Home') return min;
    if (key === 'End') return max;
    return null;
}

/** The dial's resting value: 0 when the range holds it, else its lower end. */
export const dialRest = (min: number, max: number) => (min <= 0 && max >= 0 ? 0 : min);

// ---- The filmstrip ----

/** How many frames fill a strip `width` × `height` with frames of the video's shape (w / h). */
export function stripCount(width: number, height: number, aspect: number): number {
    if (!(width > 0) || !(height > 0) || !(aspect > 0)) return 1;
    return clampTo(Math.ceil(width / (height * aspect)), 1, 40);
}

/** The time shown by each frame of the strip: the middle of its slot, inside the video. */
export function stripTimes(duration: number, count: number): number[] {
    const d = Math.max(0, duration);
    const n = Math.max(1, Math.round(count));
    return Array.from({ length: n }, (_, i) => Math.min(Math.max(0, d - 0.05), ((i + 0.5) * d) / n));
}

/** Time under a point of the strip (x in pixels from its start). */
export const timeAt = (x: number, width: number, duration: number) =>
    width > 0 ? clampTo((x / width) * duration, 0, duration) : 0;

/** Where a time sits on the strip, in pixels from its start. */
export const xAt = (t: number, width: number, duration: number) =>
    duration > 0 ? clampTo((t / duration) * width, 0, width) : 0;
