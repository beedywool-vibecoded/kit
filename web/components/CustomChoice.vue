<script setup lang="ts">
// The "Custom" segment of a duration button group: shows "Custom", or the chosen value when it is
// not one of the presets, and opens the custom duration dialog (to the second). The value keeps
// the unit of its field: minutes, hours (`unit="h"`) or seconds (`unit="s"`); `min` / `max` in it too.
import { computed, ref } from 'vue';
import DurationDialog from './DurationDialog.vue';
import { minutesLabel } from '../lib/format';
import { kt } from '../lib/kitText';

const value = defineModel<number | null>({ required: true });
const props = withDefaults(
    defineProps<{
        presets: readonly (number | null)[];
        title: string;
        unit?: 'min' | 'h' | 's';
        min?: number;
        max?: number;
        prefix?: string;
        disabled?: boolean;
    }>(),
    {
        unit: 'min',
        min: 0,
        max: 365 * 24 * 60,
        prefix: '',
        disabled: false,
    }
);
// Minutes in one unit
const per = computed(() => (props.unit === 'h' ? 60 : props.unit === 's' ? 1 / 60 : 1));
const custom = computed(() => value.value !== null && !props.presets.includes(value.value));
const open = ref(false);
function pick(minutes: number) {
    // Whole seconds, back in the field's unit
    value.value = Math.round(minutes * 60) / (per.value * 60);
}
</script>

<template>
    <button
        type="button"
        role="radio"
        class="st"
        :class="{ on: custom }"
        :aria-checked="custom"
        :disabled="disabled"
        @click="open = true"
    >
        {{ custom ? `${prefix}${minutesLabel((value ?? 0) * per)}` : kt('custom') }}
    </button>
    <DurationDialog
        v-model="open"
        :title="title"
        :initial="value && value > 0 ? value * per : Math.max(min, 1) * per"
        :min="min * per"
        :max="max * per"
        @pick="pick"
    />
</template>
