// A media query as a live boolean, for layouts that change what they render (not only how it
// looks): Verse's useMedia and VPS Admin's `phone`, one helper. CSS does the rest at the same widths.
import { onBeforeUnmount, ref, type Ref } from 'vue';

/** Inside a component: follows the query until the component goes. */
export function useMedia(query: string): Ref<boolean> {
    const mq = matchMedia(query);
    const on = ref(mq.matches);
    const update = (e: MediaQueryListEvent) => (on.value = e.matches);
    mq.addEventListener('change', update);
    onBeforeUnmount(() => mq.removeEventListener('change', update));
    return on;
}

/** The phone layout (bottom bar, one column), app-wide: the same 760 px as styles.css. */
const phoneQuery = typeof window !== 'undefined' ? window.matchMedia('(max-width: 760px)') : null;
export const phone = ref(phoneQuery?.matches ?? false);
phoneQuery?.addEventListener('change', (e) => (phone.value = e.matches));
