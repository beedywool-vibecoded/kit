<script setup lang="ts">
// Tabs of a page's sections (M3 primary tabs): one tab each, icon above the label on a phone,
// scrolling sideways when they do not fit (the hidden side fades, lib/hscroll.ts).
// `compact` (the settings page): on a phone the tabs share the row equally and show their `short`
// label, so five fit at 360 px; a sixth scrolls. A shortened tab keeps its full label for screen
// readers and the tooltip. When that row scrolls, the chosen tab is scrolled into it (an address
// that opens the sixth tab shows it chosen).
import { nextTick, onMounted, ref, watch } from 'vue';
import { kt } from '../lib/kitText';
import Icon, { type IconName } from './Icon.vue';

export interface AppTab {
    id: string;
    label: string;
    icon: IconName;
    badge?: number;
    /** Shown instead of `label` on a phone in a `compact` row */
    short?: string;
}
const tab = defineModel<string>({ required: true });
const props = defineProps<{ tabs: AppTab[]; label?: string; compact?: boolean }>();

const row = ref<HTMLElement | null>(null);
// Only the row moves, sideways, and only as far as needed to show the chosen tab whole
function reveal(smooth: boolean) {
    const nav = row.value;
    const on = nav?.querySelector<HTMLElement>('.ptab.on');
    if (!props.compact || !nav || !on || nav.scrollWidth <= nav.clientWidth + 1) return;
    const box = on.getBoundingClientRect();
    const left = box.left - nav.getBoundingClientRect().left + nav.scrollLeft;
    const right = left + box.width;
    let to = nav.scrollLeft;
    if (left < nav.scrollLeft) to = left;
    else if (right > nav.scrollLeft + nav.clientWidth) to = right - nav.clientWidth;
    if (to === nav.scrollLeft) return;
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    nav.scrollTo({ left: to, behavior: smooth && !still ? 'smooth' : 'auto' });
}
onMounted(() => reveal(false));
watch(tab, () => void nextTick(() => reveal(true)));
</script>

<template>
    <nav ref="row" class="ptabs stack" :class="{ compact }" :aria-label="label ?? kt('sections')">
        <button
            v-for="t in tabs"
            :key="t.id"
            v-tip="compact && t.short ? t.label : undefined"
            type="button"
            class="ptab st"
            :class="{ on: tab === t.id }"
            :aria-current="tab === t.id ? 'page' : undefined"
            :aria-label="compact && t.short ? t.label : undefined"
            @click="tab = t.id"
        >
            <span class="row1"
                ><Icon :name="t.icon" :size="20" :filled="tab === t.id" />
                <template v-if="compact && t.short"
                    ><span class="lbl full">{{ t.label }}</span
                    ><span class="lbl short">{{ t.short }}</span></template
                ><span v-else class="lbl">{{ t.label }}</span
                ><span v-if="t.badge" class="count">{{ t.badge }}</span></span
            >
        </button>
    </nav>
</template>

<style scoped>
.count {
    min-width: 20px;
    height: 20px;
    padding: 0 6px;
    border-radius: 10px;
    background: var(--primary);
    color: var(--on-primary);
    font-size: 12px;
    line-height: 20px;
    text-align: center;
}
</style>
