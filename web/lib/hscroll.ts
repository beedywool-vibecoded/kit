// Rows that scroll sideways (button groups, page tabs): no scrollbar, and their sides fade where
// more is hidden, so it shows they scroll. `data-fade` is "l", "r", "l r" or absent (all visible).
const SELECTOR = '.segmented, .btn-group, .ptabs, [data-hscroll]';

function update(el: HTMLElement) {
    const max = el.scrollWidth - el.clientWidth;
    const parts: string[] = [];
    if (max > 1) {
        if (el.scrollLeft > 1) parts.push('l');
        if (el.scrollLeft < max - 1) parts.push('r');
    }
    const v = parts.join(' ');
    if ((el.dataset.fade ?? '') !== v) {
        if (v) el.dataset.fade = v;
        else delete el.dataset.fade;
    }
}

// Also tells each row its first size once it's laid out: that's when a new row gets its fade,
// without reading the layout of the page in between (that read forced a whole layout on every
// change anywhere, as a list of 2000 songs filled)
const sized = new ResizeObserver((entries) => entries.forEach((e) => update(e.target as HTMLElement)));
const watched = new WeakSet<Element>();

function scan(root: ParentNode) {
    root.querySelectorAll<HTMLElement>(SELECTOR).forEach((el) => {
        if (watched.has(el)) return;
        watched.add(el);
        sized.observe(el);
    });
}

export function initHScroll() {
    // Scrolling (any row, captured once at the document)
    document.addEventListener(
        'scroll',
        (e) => {
            const t = e.target;
            if (t instanceof HTMLElement && t.matches(SELECTOR)) update(t);
        },
        { capture: true, passive: true }
    );
    // Rows that appear (watched from then on), or whose buttons change (measured again)
    let queued = false;
    const changed = new Set<HTMLElement>();
    new MutationObserver((records) => {
        for (const r of records) {
            const at = r.target instanceof Element ? r.target : r.target.parentElement;
            const row = at?.closest<HTMLElement>(SELECTOR);
            if (row && watched.has(row)) changed.add(row);
        }
        if (queued) return;
        queued = true;
        requestAnimationFrame(() => {
            queued = false;
            scan(document);
            for (const el of changed) if (el.isConnected) update(el);
            changed.clear();
        });
    }).observe(document.body, { childList: true, subtree: true, characterData: true });
    scan(document);
}
