// useLoadState: the timing rules of loading (lib/loadTiming.ts) for a piece of a page. Give it what
// says the data is here, a ref or a getter (null, undefined and false mean "not yet") or a promise,
// and read `phase`: 'wait' (keep the skeleton's place, invisible), 'skeleton' (show it), 'content'.
// Most pages use <LoadSwap :ready> instead, which draws all of it.
//
//   const { phase } = useLoadState(() => songs.value);   // the content once songs isn't null
//   const { phase } = useLoadState(api('/invites/x'));   // the content once the promise settles
//
// Data already there when it starts (local, cached, a saved copy) is content at once: no skeleton,
// no fade. Data that goes back to null (a refetch) keeps the content: the skeleton never comes back
// unless `key` changes (another song, another person) or `reset()` is called.
import { computed, getCurrentScope, onScopeDispose, ref, watch, type Ref, type WatchSource } from 'vue';
import { createLoadTimer, type LoadPhase, type LoadTimerOptions } from './loadTiming';

export { SKELETON_DELAY, SKELETON_MIN, type LoadPhase } from './loadTiming';

export interface LoadStateOptions extends Pick<LoadTimerOptions, 'delay' | 'min'> {
    /** A new subject: when it changes the content waits again, and the skeleton may show for it */
    key?: WatchSource<unknown>;
}

/** Whether a value counts as "the data is here": anything but null, undefined and false */
export const isLoaded = (v: unknown) => v !== null && v !== undefined && v !== false;

const isPromise = (v: unknown): v is Promise<unknown> =>
    typeof v === 'object' && v !== null && typeof (v as { then?: unknown }).then === 'function';

export function useLoadState(source: WatchSource<unknown> | Promise<unknown>, options: LoadStateOptions = {}) {
    const phase = ref<LoadPhase>('wait');
    const error = ref<unknown>(null);
    // Data already here at the start (local, cached) is content before the first render, with no
    // skeleton even with delay 0
    const read = () => (typeof source === 'function' ? (source as () => unknown)() : (source as Ref<unknown>).value);
    const now = !isPromise(source) && isLoaded(read());
    if (now) phase.value = 'content';
    const timer = createLoadTimer({
        delay: options.delay,
        min: options.min,
        ready: now,
        onChange: (p) => (phase.value = p),
    });

    if (isPromise(source)) {
        source.then(
            () => timer.ready(),
            (e: unknown) => {
                error.value = e;
                timer.ready();
            }
        );
    } else {
        watch(source, (v) => (isLoaded(v) ? timer.ready() : timer.unready()), { flush: 'sync' });
        if (options.key !== undefined)
            watch(options.key, () => {
                timer.reset();
                // The new subject's data may be there already (cached)
                if (isLoaded(read())) timer.ready();
            });
    }

    if (getCurrentScope()) onScopeDispose(() => timer.dispose());
    return {
        /** 'wait' | 'skeleton' | 'content' */
        phase: phase as Readonly<Ref<LoadPhase>>,
        /** The skeleton is on screen */
        skeleton: computed(() => phase.value === 'skeleton'),
        /** The content is shown (and stays shown through refetches) */
        content: computed(() => phase.value === 'content'),
        /** The promise's error, if it failed (the content shows: say so there) */
        error,
        /** Another subject: back to waiting */
        reset: () => timer.reset(),
    };
}
