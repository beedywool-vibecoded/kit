// Swapping content in place (tabs): the old content leaves before the new one comes, and its data
// may load just after. The holder keeps its height meanwhile, so the page never gets shorter for
// a moment and the scroll position does not snap. Released a little after the new content is in.
import { onBeforeUnmount, ref } from 'vue';

export function useHoldHeight(settleMs = 700) {
    const holder = ref<HTMLElement>();
    let release: ReturnType<typeof setTimeout> | undefined;
    function hold() {
        clearTimeout(release);
        const el = holder.value;
        if (el) el.style.minHeight = `${el.offsetHeight}px`;
    }
    function settle() {
        clearTimeout(release);
        release = setTimeout(() => holder.value?.style.removeProperty('min-height'), settleMs);
    }
    onBeforeUnmount(() => clearTimeout(release));
    return { holder, hold, settle };
}
