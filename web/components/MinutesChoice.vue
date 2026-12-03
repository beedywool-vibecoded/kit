<script setup lang="ts">
// Connected button group of minutes with a "None" choice, the last one opens the custom duration
// dialog (rewards and penalties of tasks and check-ins)
import { computed, ref } from 'vue';
import DurationDialog from './DurationDialog.vue';
import { minutesLabel } from '../lib/format';
import { kt } from '../lib/kitText';

const minutes = defineModel<number>({ required: true });
// `min` / `ceil`: choices below or above are disabled (a rule that can only get stricter)
const props = withDefaults(
    defineProps<{
        label: string;
        presets?: number[];
        max?: number;
        prefix?: string;
        min?: number;
        ceil?: number;
        none?: string;
    }>(),
    {
        presets: () => [0, 15, 60, 240],
        max: 1440,
        prefix: '',
        min: 0,
        ceil: Infinity,
        none: () => kt('none'),
    }
);

const custom = ref(false);
const isPreset = computed(() => props.presets.includes(minutes.value));
const short = (m: number) =>
    m === 0
        ? props.none
        : m % 1440 === 0
          ? `${props.prefix}${m / 1440}d`
          : m % 60 === 0
            ? `${props.prefix}${m / 60}h`
            : `${props.prefix}${m}m`;
</script>

<template>
    <div class="segmented" role="radiogroup" :aria-label="label">
        <button
            v-for="p in presets"
            :key="p"
            type="button"
            role="radio"
            class="st"
            :class="{ on: minutes === p }"
            :aria-checked="minutes === p"
            :disabled="p < min || p > ceil"
            @click="minutes = p"
        >
            {{ short(p) }}
        </button>
        <button
            type="button"
            role="radio"
            class="st"
            :class="{ on: !isPreset }"
            :aria-checked="!isPreset"
            @click="custom = true"
        >
            {{ isPreset ? kt('custom') : `${prefix}${minutesLabel(minutes)}` }}
        </button>
    </div>
    <DurationDialog
        v-model="custom"
        :title="label"
        :initial="minutes || 30"
        :max="Math.min(max, ceil)"
        @pick="minutes = Math.min(ceil, Math.max(min, $event))"
    />
</template>
