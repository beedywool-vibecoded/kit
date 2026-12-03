// Height animations for things that fold open and shut: the Collapse wrapper (content that appears
// or goes away) and lists that grow or shrink in place (the event history's "Show all").

const EASE = 'cubic-bezier(0.2, 0, 0, 1)';
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
/** Longer moves take a little longer, so big and small folds feel like the same motion. */
const duration = (px: number) => Math.round(Math.min(520, 240 + Math.abs(px) * 0.4));

/** Animate el's height between two values, clipping what overflows while it moves. */
export function animateHeight(el: HTMLElement, from: number, to: number): Promise<void> {
    if (reduced() || from === to) return Promise.resolve();
    const overflow = el.style.overflow;
    el.style.overflow = 'clip';
    const a = el.animate([{ height: `${from}px` }, { height: `${to}px` }], {
        duration: duration(to - from),
        easing: EASE,
    });
    return a.finished.then(
        () => void (el.style.overflow = overflow),
        () => void (el.style.overflow = overflow)
    );
}

// In a flex or grid parent the gap before an item stays while its height is 0, so the gap is
// folded too: the item's top margin runs from minus the gap to 0.
function parentGap(el: HTMLElement): number {
    const p = el.parentElement;
    if (!p || !el.previousElementSibling) return 0;
    const cs = getComputedStyle(p);
    if (!/flex|grid/.test(cs.display)) return 0;
    const column = cs.display.includes('grid') || cs.flexDirection.startsWith('column');
    return column ? parseFloat(cs.rowGap) || 0 : 0;
}

function fold(el: HTMLElement, opening: boolean, done: () => void) {
    // Not shown (inside a closed dialog): nothing to see fold, and its height would read 0, so the
    // fold would pin it shut until the animation ends and then jump open in front of everyone
    if (reduced() || !el.getClientRects().length) return done();
    const h = el.scrollHeight;
    const gap = parentGap(el);
    const shut = { height: '0px', marginTop: `${-gap}px`, opacity: 0, translate: '0 -6px' };
    const open = { height: `${h}px`, marginTop: '0px', opacity: 1, translate: '0 0' };
    el.style.overflow = 'clip';
    let a = el.animate(opening ? [shut, open] : [open, shut], { duration: duration(h), easing: EASE });
    // Opening content that grows meanwhile (a list arriving, pictures loading) was cut to its first
    // height until the fold ended: the fold aims again at the new height, from where it is
    let ro: ResizeObserver | null = null;
    const end = () => {
        ro?.disconnect();
        el.style.overflow = '';
        done();
    };
    a.onfinish = a.oncancel = end;
    if (opening && typeof ResizeObserver !== 'undefined') {
        let target = h;
        ro = new ResizeObserver(() => {
            const next = el.scrollHeight;
            if (Math.abs(next - target) < 1) return;
            target = next;
            const cs = getComputedStyle(el);
            const from = {
                height: `${el.getBoundingClientRect().height}px`,
                marginTop: cs.marginTop,
                opacity: cs.opacity,
            };
            const t = Number(a.currentTime ?? 0);
            const left = Math.max(120, duration(next) - t);
            a.onfinish = a.oncancel = null;
            a.cancel();
            a = el.animate([from, { height: `${next}px`, marginTop: '0px', opacity: 1 }], {
                duration: left,
                easing: EASE,
            });
            a.onfinish = a.oncancel = end;
        });
        ro.observe(el.firstElementChild ?? el);
    }
}

/** <Transition> hooks for content that folds open (enter) and shut (leave). */
export const foldHooks = {
    onEnter: (el: Element, done: () => void) => fold(el as HTMLElement, true, done),
    onLeave: (el: Element, done: () => void) => fold(el as HTMLElement, false, done),
};
