<script setup lang="ts">
// Settings → Appearance, in an app with media (MediaViewer, MediaEditor): side by side Automatic, Always
// or Never (lib/sideBySide.ts says what each does), kept on this device. One `.setting` row of the
// app's card, like the theme's, with a connected button group.
import { computed } from 'vue';
import { sideBySide, SIDE_BY_SIDE, type SideBySide } from '../lib/sideBySide';
import { kt } from '../lib/kitText';

const WORD: Record<SideBySide, () => string> = {
    auto: () => kt('sbsAuto'),
    always: () => kt('sbsAlways'),
    never: () => kt('sbsNever'),
};
const options = computed(() => SIDE_BY_SIDE.map((id) => ({ id, label: WORD[id]() })));
</script>

<template>
    <div class="setting sbs">
        <div class="grow">
            <div>{{ kt('sbsTitle') }}</div>
            <div class="muted small">{{ kt('sbsHint') }}</div>
        </div>
        <div class="segmented" role="radiogroup" :aria-label="kt('sbsTitle')">
            <button
                v-for="o in options"
                :key="o.id"
                type="button"
                role="radio"
                class="st"
                :class="{ on: sideBySide === o.id }"
                :aria-checked="sideBySide === o.id"
                @click="sideBySide = o.id"
            >
                {{ o.label }}
            </button>
        </div>
    </div>
</template>

<style scoped>
.sbs {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 16px;
}
.grow {
    flex: 1 1 240px;
}
</style>
