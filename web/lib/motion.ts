// M3 Expressive motion: springs (stiffness, damping ratio) turned into CSS linear() easings for the
// Web Animations API. Spatial springs move and resize things (they may overshoot a little); effects
// springs fade and recolor (no overshoot). Values from the M3 Expressive motion scheme.

interface Spring {
    stiffness: number;
    damping: number;
}

export const SPRINGS = {
    fastSpatial: { stiffness: 800, damping: 0.6 },
    defaultSpatial: { stiffness: 380, damping: 0.8 },
    slowSpatial: { stiffness: 200, damping: 0.8 },
    fastEffects: { stiffness: 3800, damping: 1 },
    defaultEffects: { stiffness: 1600, damping: 1 },
    slowEffects: { stiffness: 800, damping: 1 },
    // A picture growing from its tile to the whole screen and back (MediaViewer): a long way to go, so
    // slower than a fade, and no overshoot (it would show past the tile's corners)
    flight: { stiffness: 400, damping: 1 },
} satisfies Record<string, Spring>;

export type SpringName = keyof typeof SPRINGS;

/** Position of a unit spring released from 0 towards 1, at time t (seconds). */
function position({ stiffness, damping }: Spring, t: number): number {
    const w0 = Math.sqrt(stiffness);
    if (damping < 1) {
        const wd = w0 * Math.sqrt(1 - damping * damping);
        return 1 - Math.exp(-damping * w0 * t) * (Math.cos(wd * t) + ((damping * w0) / wd) * Math.sin(wd * t));
    }
    return 1 - Math.exp(-w0 * t) * (1 + w0 * t);
}

const cache = new Map<SpringName, { easing: string; duration: number }>();
const supportsLinear = typeof CSS !== 'undefined' && CSS.supports('animation-timing-function', 'linear(0, 1)');

/** Easing and duration (ms) of a spring: settled once within 0.1 % of its target. */
export function spring(name: SpringName): { easing: string; duration: number } {
    const hit = cache.get(name);
    if (hit) return hit;
    const s = SPRINGS[name];
    let end = 0.05;
    // Settling time: the last moment the spring is still 0.1 % away from its target
    for (let t = 0; t < 3; t += 0.002) if (Math.abs(1 - position(s, t)) > 0.001) end = t;
    const steps = 48;
    const points = Array.from({ length: steps + 1 }, (_, i) =>
        (i === steps ? 1 : position(s, (end * i) / steps)).toFixed(4)
    );
    const out = {
        easing: supportsLinear
            ? `linear(${points.join(', ')})`
            : s.damping < 1
              ? 'cubic-bezier(0.34, 1.4, 0.64, 1)'
              : 'cubic-bezier(0.2, 0, 0, 1)',
        duration: Math.round(end * 1000),
    };
    cache.set(name, out);
    return out;
}

/** Where a spring released from 0 towards 1 is at `ms`, for values JS moves frame by frame. */
export function springAt(name: SpringName, ms: number): number {
    return ms >= spring(name).duration ? 1 : position(SPRINGS[name], ms / 1000);
}

export const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** element.animate with a named spring; finished at once when motion is reduced. */
export function animate(
    el: Element,
    keyframes: Keyframe[],
    name: SpringName,
    opts: KeyframeAnimationOptions = {}
): Animation {
    const { easing, duration } = spring(name);
    return el.animate(keyframes, { easing, duration: reducedMotion() ? 0 : duration, fill: 'both', ...opts });
}

/**
 * Scrolls the page to `top` along a spring (no overshoot by default: a page that bounced past its
 * place would read as a glitch). Stops where it is the moment the person scrolls or touches: the
 * page is theirs again. Instant when motion is reduced.
 */
let gliding: AbortController | null = null;
export function glideScrollTo(top: number, name: SpringName = 'slowEffects') {
    gliding?.abort();
    const from = window.scrollY;
    const to = Math.max(0, top);
    if (reducedMotion() || Math.abs(to - from) < 2) return void window.scrollTo(0, to);
    const run = new AbortController();
    gliding = run;
    for (const ev of ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const)
        window.addEventListener(ev, () => run.abort(), { once: true, passive: true, signal: run.signal });
    const s = SPRINGS[name];
    const { duration } = spring(name);
    const start = performance.now();
    const step = (now: number) => {
        if (run.signal.aborted) return;
        const t = (now - start) / 1000;
        if (t * 1000 >= duration) {
            window.scrollTo(0, to);
            return run.abort(); // done: its listeners go
        }
        window.scrollTo(0, from + (to - from) * position(s, t));
        requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
}
