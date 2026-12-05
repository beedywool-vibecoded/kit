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

// The box of el at rest, from its styles: padding and borders fold with the height (a card with
// 20 px of padding would otherwise stop at 40 px, then vanish), and its full height counts them
function restBox(el: HTMLElement) {
    const cs = getComputedStyle(el);
    const px = (v: string) => parseFloat(v) || 0;
    const edges = {
        paddingTop: cs.paddingTop,
        paddingBottom: cs.paddingBottom,
        borderTopWidth: cs.borderTopWidth,
        borderBottomWidth: cs.borderBottomWidth,
    };
    const pad = px(cs.paddingTop) + px(cs.paddingBottom);
    const border = px(cs.borderTopWidth) + px(cs.borderBottomWidth);
    const borderBox = cs.boxSizing === 'border-box';
    // Children's margins sit inside a flex or grid box, or one with padding or borders; elsewhere
    // they may collapse through it
    const margins = pad + border > 0 || /flex|grid/.test(cs.display);
    /** The children's span, from layout boxes (no transforms): scrollHeight can't be used while the
     *  height is clamped, since a row centred in its box overflows above too and only the part
     *  below counts (a field and a button folded open stopped at half their height, then jumped) */
    const span = () => {
        let top = Infinity;
        let bottom = -Infinity;
        for (const k of el.children) {
            if (!(k instanceof HTMLElement) || !k.offsetParent) continue;
            const ks = getComputedStyle(k);
            if (ks.position === 'absolute' || ks.position === 'fixed') continue;
            top = Math.min(top, k.offsetTop - (margins ? px(ks.marginTop) : 0));
            bottom = Math.max(bottom, k.offsetTop + k.offsetHeight + (margins ? px(ks.marginBottom) : 0));
        }
        return bottom > top ? bottom - top : null;
    };
    /** The height to aim at: the content plus, for a border-box, the padding and borders at rest.
     *  Text alone (no child boxes): scrollHeight less the padding it has right now */
    const height = () => {
        let content = span();
        if (content === null) {
            const now = getComputedStyle(el);
            content = el.scrollHeight - px(now.paddingTop) - px(now.paddingBottom);
        }
        return borderBox ? content + pad + border : content;
    };
    return { edges, height };
}

function fold(el: HTMLElement, opening: boolean, done: () => void) {
    // Not shown (inside a closed dialog): nothing to see fold, and its height would read 0, so the
    // fold would pin it shut until the animation ends and then jump open in front of everyone
    if (reduced() || !el.getClientRects().length) return done();
    const box = restBox(el);
    const h = box.height();
    const gap = parentGap(el);
    const flat = { paddingTop: '0px', paddingBottom: '0px', borderTopWidth: '0px', borderBottomWidth: '0px' };
    const shut = { height: '0px', ...flat, marginTop: `${-gap}px`, opacity: 0, translate: '0 -6px' };
    const open = { height: `${h}px`, ...box.edges, marginTop: '0px', opacity: 1, translate: '0 0' };
    el.style.overflow = 'clip';
    let a = el.animate(opening ? [shut, open] : [open, shut], { duration: duration(h), easing: EASE });
    // Opening content that grows meanwhile (a list arriving, pictures loading, a text area sizing
    // itself) was cut to its first height until the fold ended: the fold aims again at the new
    // height, from where it is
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
            const next = box.height();
            if (Math.abs(next - target) < 1) return;
            target = next;
            const cs = getComputedStyle(el);
            const from = {
                height: `${el.getBoundingClientRect().height}px`,
                paddingTop: cs.paddingTop,
                paddingBottom: cs.paddingBottom,
                borderTopWidth: cs.borderTopWidth,
                borderBottomWidth: cs.borderBottomWidth,
                marginTop: cs.marginTop,
                opacity: cs.opacity,
            };
            const t = Number(a.currentTime ?? 0);
            const left = Math.max(120, duration(next) - t);
            a.onfinish = a.oncancel = null;
            a.cancel();
            a = el.animate([from, { height: `${next}px`, ...box.edges, marginTop: '0px', opacity: 1 }], {
                duration: left,
                easing: EASE,
            });
            a.onfinish = a.oncancel = end;
        });
        // Every child: any of them may grow, not only the first
        const kids = el.children.length ? [...el.children] : [el];
        for (const k of kids) ro.observe(k);
    }
}

/** <Transition> hooks for content that folds open (enter) and shut (leave). */
export const foldHooks = {
    onEnter: (el: Element, done: () => void) => fold(el as HTMLElement, true, done),
    onLeave: (el: Element, done: () => void) => fold(el as HTMLElement, false, done),
};
