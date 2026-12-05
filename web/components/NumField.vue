<script setup lang="ts">
// M3 filled text field for a number (the global `.tf` look). Empty means "no value" (null): a
// filter left open (Escale, Pogo utils). A comma counts as the decimal point. `integer` takes whole
// numbers only; `min` / `max` show what's wrong under the field while the value is kept as typed,
// so typing can go on (the form decides whether to save). `required`: an emptied field says so
// (Roundbar's settings can't be saved without a number). `help`: a one-line hint under it.
import { computed } from 'vue';
import { kt } from '../lib/kitText';

const model = defineModel<number | null>({ required: true });
const props = defineProps<{
    label: string;
    placeholder?: string;
    suffix?: string;
    integer?: boolean;
    min?: number;
    max?: number;
    help?: string;
    required?: boolean;
    // The words of the checks, for an app in another language
    messages?: { below?: (min: number) => string; above?: (max: number) => string };
}>();

const text = computed({
    get: () => (model.value == null || !Number.isFinite(model.value) ? '' : String(model.value)),
    set: (v: string) => {
        const s = v.trim().replace(',', '.');
        const n = props.integer ? Number.parseInt(s, 10) : Number.parseFloat(s);
        model.value = s === '' || Number.isNaN(n) ? null : n;
    },
});
const error = computed(() => {
    const v = model.value;
    if (v == null || Number.isNaN(v)) return props.required ? kt('numRequired') : '';
    if (props.min != null && v < props.min)
        return props.messages?.below?.(props.min) ?? kt('numBelow', String(props.min));
    if (props.max != null && v > props.max)
        return props.messages?.above?.(props.max) ?? kt('numAbove', String(props.max));
    return '';
});
</script>

<template>
    <div class="num">
        <label class="tf" :class="{ invalid: !!error }">
            <span class="lbl">{{ label }}</span>
            <span class="row-in">
                <input
                    v-model.lazy="text"
                    :inputmode="integer ? 'numeric' : 'decimal'"
                    :placeholder="placeholder"
                    :aria-invalid="!!error || undefined"
                />
                <span v-if="suffix" class="suffix">{{ suffix }}</span>
            </span>
        </label>
        <p v-if="error" class="help err">{{ error }}</p>
        <p v-else-if="help" class="help">{{ help }}</p>
    </div>
</template>

<style scoped>
.num {
    min-width: 0;
}
.row-in {
    display: flex;
    align-items: center;
    gap: 6px;
}
input {
    flex: 1;
    font-variant-numeric: tabular-nums;
}
input::placeholder {
    color: var(--on-sv);
    opacity: 0.7;
}
.suffix {
    color: var(--on-sv);
    font-size: 13px;
}
.tf.invalid {
    border-bottom-color: var(--error);
}
.help {
    margin: 4px 16px 0;
    color: var(--on-sv);
    font-size: 12px;
}
.help.err {
    color: var(--error);
}
</style>
