// Hooks for a <TransitionGroup :css="false">: items fold open (height and fade) as they arrive and
// fold shut as they go, so the rows below slide instead of jumping (the motion of M3Grow, for lists).
// Reduced motion: instant. (Was Lock's lib/fold.ts: renamed, the kit's fold.ts is the book posture.)
const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

function run(el: Element, from: string, to: string, done: () => void, fadeIn: boolean) {
    const e = el as HTMLElement;
    if (reduced()) return done();
    e.style.overflow = 'hidden';
    e.style.height = from;
    e.style.opacity = fadeIn ? '0' : '1';
    void e.offsetHeight;
    e.style.transition = 'height 0.3s cubic-bezier(0.05, 0.7, 0.1, 1), opacity 0.22s cubic-bezier(0.2, 0, 0, 1)';
    e.style.height = to;
    e.style.opacity = fadeIn ? '1' : '0';
    const end = (ev: TransitionEvent) => {
        if (ev.target !== e || ev.propertyName !== 'height') return;
        e.removeEventListener('transitionend', end);
        done();
    };
    e.addEventListener('transitionend', end);
}

export const foldEnter = (el: Element, done: () => void) =>
    run(el, '0px', `${(el as HTMLElement).scrollHeight}px`, done, true);
export const foldLeave = (el: Element, done: () => void) =>
    run(el, `${(el as HTMLElement).offsetHeight}px`, '0px', done, false);
export function foldClean(el: Element) {
    const e = el as HTMLElement;
    for (const p of ['height', 'overflow', 'opacity', 'transition']) e.style.removeProperty(p);
}
