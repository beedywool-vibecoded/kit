// The timing rules of a loading placeholder (design.md §11, "Loading"), with no Vue in it so its test
// runs with fake timers. A load that ends within SKELETON_DELAY goes straight to the content: no grey
// flash. A slower one shows the skeleton, which then stays at least SKELETON_MIN, so it never blinks
// in and out. Once the content is shown it stays: a refetch or a background refresh never brings the
// skeleton back (only `reset()`, for another subject, does).

/** Nothing is drawn for this long: most loads end before it */
export const SKELETON_DELAY = 300;
/** Once drawn, the skeleton stays at least this long */
export const SKELETON_MIN = 500;

/** `wait`: the skeleton holds its place, invisible; `skeleton`: it shows; `content`: the data is in */
export type LoadPhase = 'wait' | 'skeleton' | 'content';

export interface LoadTimerOptions {
    /** ms before the skeleton shows (SKELETON_DELAY); 0 shows it at once */
    delay?: number;
    /** ms the skeleton stays once shown (SKELETON_MIN) */
    min?: number;
    /** The data is already here (local, cached, a saved copy): the content shows at once */
    ready?: boolean;
    /** Called on every phase change */
    onChange?: (phase: LoadPhase) => void;
}

export interface LoadTimer {
    readonly phase: LoadPhase;
    /** The data is in: the content shows now, or once the skeleton has had its minimum time */
    ready(): void;
    /** The data went away before it was shown (a cancelled load): the content waits again. No effect
     *  once the content is shown: a refetch keeps the old content until the new one is in */
    unready(): void;
    /** Another subject (another song, another person): back to waiting, the skeleton may show again */
    reset(): void;
    /** Stop the timers (the component is gone) */
    dispose(): void;
}

export function createLoadTimer(options: LoadTimerOptions = {}): LoadTimer {
    const delay = Math.max(0, options.delay ?? SKELETON_DELAY);
    const min = Math.max(0, options.min ?? SKELETON_MIN);
    let phase: LoadPhase = options.ready ? 'content' : 'wait';
    let isReady = !!options.ready;
    let armedAt = 0;
    let shownAt = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const set = (p: LoadPhase) => {
        if (p === phase) return;
        phase = p;
        options.onChange?.(p);
    };
    const clear = () => {
        clearTimeout(timer);
        timer = undefined;
    };
    const show = () => {
        clear();
        set('skeleton');
        // When it was due rather than when the timer ran: a late timer doesn't stretch the minimum
        shownAt = armedAt + delay;
        if (isReady) finish();
    };
    // The content replaces the skeleton once the skeleton has been seen long enough
    const finish = () => {
        clear();
        if (phase === 'wait') return set('content');
        const left = min - (Date.now() - shownAt);
        if (left <= 0) set('content');
        else timer = setTimeout(() => set('content'), left);
    };
    const arm = () => {
        clear();
        armedAt = Date.now();
        if (delay === 0) show();
        else timer = setTimeout(show, delay);
    };
    if (phase === 'wait') arm();

    return {
        get phase() {
            return phase;
        },
        ready() {
            if (isReady && phase === 'content') return;
            isReady = true;
            if (phase !== 'content') finish();
        },
        unready() {
            if (phase === 'content' || !isReady) return;
            isReady = false;
            // A finish pending at the end of the skeleton's minimum is called off; still waiting,
            // the delay goes on from where it was
            if (phase === 'skeleton') clear();
        },
        reset() {
            isReady = false;
            set('wait');
            arm();
        },
        dispose: clear,
    };
}
