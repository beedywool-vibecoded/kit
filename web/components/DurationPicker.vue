<script setup lang="ts">
// Connected button group of duration presets, the last one opens the custom duration dialog.
// With `allowRandom`, a "Random" segment picks a range instead (shortest and longest).
import { computed, ref } from 'vue';
import DurationDialog from './DurationDialog.vue';
import Icon from './Icon.vue';
import { minutesLabel } from '../lib/format';
import { kt } from '../lib/kitText';

const minutes = defineModel<number>({ required: true });
const random = defineModel<boolean>('random', { default: false });
const range = defineModel<{ min: number; max: number }>('range', { default: () => ({ min: 60, max: 180 }) });
const props = withDefaults(
    defineProps<{ presets?: number[]; label: string; prefix?: string; allowRandom?: boolean }>(),
    {
        presets: () => [15, 60, 1440],
        prefix: '',
        allowRandom: false,
    }
);

const custom = ref(false);
const isPreset = computed(() => props.presets.includes(minutes.value));
const short = (m: number) => (m % 1440 === 0 ? `${m / 1440}d` : m % 60 === 0 ? `${m / 60}h` : `${m}m`);

function preset(p: number) {
    random.value = false;
    minutes.value = p;
}
function pickCustom(m: number) {
    random.value = false;
    minutes.value = m;
}

// Range bounds: one dialog for both, the other bound follows so that shortest <= longest
const bound = ref<'min' | 'max' | null>(null);
const boundOpen = computed({ get: () => bound.value !== null, set: (v) => !v && (bound.value = null) });
function setBound(m: number) {
    const r = { ...range.value };
    if (bound.value === 'min') {
        r.min = m;
        if (r.max < m) r.max = m;
    } else {
        r.max = m;
        if (r.min > m) r.min = m;
    }
    range.value = r;
}
</script>

<template>
    <div class="segmented" :class="{ tight: allowRandom }" role="radiogroup" :aria-label="label">
        <button
            v-for="p in presets"
            :key="p"
            type="button"
            role="radio"
            class="st"
            :class="{ on: !random && minutes === p }"
            :aria-checked="!random && minutes === p"
            @click="preset(p)"
        >
            {{ prefix }}{{ short(p) }}
        </button>
        <button
            type="button"
            role="radio"
            class="st"
            :class="{ on: !random && !isPreset }"
            :aria-checked="!random && !isPreset"
            @click="custom = true"
        >
            {{ isPreset || random ? kt('custom') : `${prefix}${minutesLabel(minutes)}` }}
        </button>
        <button
            v-if="allowRandom"
            type="button"
            role="radio"
            class="st"
            :class="{ on: random }"
            :aria-checked="random"
            :aria-label="kt('random')"
            @click="random = true"
        >
            <Icon name="random" :size="18" /> <span class="rnd">{{ kt('random') }}</span>
        </button>
    </div>
    <div v-if="allowRandom && random" class="range" role="group" :aria-label="kt('randomRange')">
        <button type="button" class="bound st" @click="bound = 'min'">
            <span class="lbl">{{ kt('shortest') }}</span>
            <b>{{ minutesLabel(range.min) }}</b>
        </button>
        <span class="to muted small">to</span>
        <button type="button" class="bound st" @click="bound = 'max'">
            <span class="lbl">{{ kt('longest') }}</span>
            <b>{{ minutesLabel(range.max) }}</b>
        </button>
    </div>
    <DurationDialog v-model="custom" :title="label" :initial="minutes" @pick="pickCustom" />
    <DurationDialog
        v-if="allowRandom"
        v-model="boundOpen"
        :title="kt(bound === 'max' ? 'longestDuration' : 'shortestDuration')"
        :initial="bound === 'max' ? range.max : range.min"
        @pick="setBound"
    />
</template>

<style scoped>
/* Five segments with Random: a little less padding so they fit a phone card */
.segmented.tight > button {
    padding: 0 12px;
}
/* Small phones: the Random segment keeps only its icon so the group fits */
@media (max-width: 400px) {
    .segmented.tight > button {
        padding: 0 10px;
    }
    .rnd {
        display: none;
    }
}
.range {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-top: 12px;
}
.bound {
    display: flex;
    flex: 1;
    flex-direction: column;
    align-items: flex-start;
    gap: 2px;
    min-width: 0;
    padding: 10px 16px;
    border: none;
    border-radius: 16px;
    background: var(--sch);
    color: var(--on-surface);
    font: inherit;
    text-align: left;
    cursor: pointer;
}
.bound .lbl {
    color: var(--on-sv);
    font-size: 12px;
    font-weight: 500;
}
.bound b {
    font-size: 16px;
    font-weight: 600;
}
.to {
    flex: none;
}
</style>
