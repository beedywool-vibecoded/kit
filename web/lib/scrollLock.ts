// Locks page scrolling while at least one modal is open. Counted, so nested dialogs
// unlock only when the last one closes. The scrollbar gutter is kept to avoid a jump (styles.css
// gives html `scrollbar-gutter: stable` once, so nothing is set here).
// A dark full-screen layer (viewer, editor, slideshow) passes `stage`: the kept gutter would
// otherwise show a light strip beside it where scrollbars take room (desktop Linux, Windows),
// so the page's background turns to the stage's while one is open.
let count = 0;
let stages = 0;

export function lockScroll(stage = false) {
    const root = document.documentElement;
    if (count++ === 0) root.style.overflow = 'hidden';
    if (stage && stages++ === 0) root.style.background = 'var(--stage, #000)';
}

export function unlockScroll(stage = false) {
    const root = document.documentElement;
    if (stage && stages > 0 && --stages === 0) root.style.background = '';
    if (count > 0 && --count === 0) root.style.overflow = '';
}
