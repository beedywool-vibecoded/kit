// Scrolling on a page change waits for the old page to fade out (App.vue's page transition):
// scrolling at once made the page being left jump to the top before it disappeared.
let waiting: (() => void)[] = [];

/** Resolves once the page being left is gone (at most 400 ms, in case there is no transition). */
export function afterPageLeave(): Promise<void> {
    return new Promise((resolve) => {
        const t = setTimeout(done, 400);
        function done() {
            clearTimeout(t);
            waiting = waiting.filter((f) => f !== done);
            resolve();
        }
        waiting.push(done);
    });
}

/** App.vue: the old page has left. */
export function pageLeft() {
    for (const f of [...waiting]) f();
}
