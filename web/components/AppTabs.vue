<script setup lang="ts">
// Tabs of a page's sections (M3 primary tabs): one tab each, icon above the label on a phone,
// scrolling sideways when they do not fit (the hidden side fades, lib/hscroll.ts).
import { kt } from '../lib/kitText';
import Icon, { type IconName } from './Icon.vue';

export interface AppTab {
    id: string;
    label: string;
    icon: IconName;
    badge?: number;
}
const tab = defineModel<string>({ required: true });
defineProps<{ tabs: AppTab[]; label?: string }>();
</script>

<template>
    <nav class="ptabs stack" :aria-label="label ?? kt('sections')">
        <button
            v-for="t in tabs"
            :key="t.id"
            type="button"
            class="ptab st"
            :class="{ on: tab === t.id }"
            :aria-current="tab === t.id ? 'page' : undefined"
            @click="tab = t.id"
        >
            <span class="row1"
                ><Icon :name="t.icon" :size="20" :filled="tab === t.id" /> {{ t.label
                }}<span v-if="t.badge" class="count">{{ t.badge }}</span></span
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
