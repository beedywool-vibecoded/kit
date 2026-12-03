<script setup lang="ts">
// Custom duration, to the second: days, hours, minutes and seconds, each moved by 1 or by 10. Works
// on the total, so going below zero in one unit borrows from the one above. In and out in minutes
// (a fraction for seconds: 90.5 = 1h 30m 30s); `max` in minutes too.
import { computed, ref, watch } from 'vue';
import M3Dialog from './M3Dialog.vue';
import Icon from './Icon.vue';
import M3Shape from './M3Shape.vue';
import { minutesLabel } from '../lib/format';
import { kt } from '../lib/kitText';

const open = defineModel<boolean>({ required: true });
const props = withDefaults(
    defineProps<{ title?: string; action?: string; initial?: number; max?: number; min?: number }>(),
    {
        title: () => kt('customDuration'),
        action: () => kt('set'),
        initial: 120,
        max: 60 * 24 * 365,
        min: 0,
    }
);
const emit = defineEmits<{ pick: [minutes: number] }>();

// Total in seconds
const total = ref(0);
watch(open, (v) => v && (total.value = Math.round(props.initial * 60)), { immediate: true });
const maxSec = computed(() => Math.round(props.max * 60));
const minSec = computed(() => Math.max(1, Math.round(props.min * 60)));

const UNITS = [
    { key: 'd', label: () => kt('days'), size: 86400 },
    { key: 'h', label: () => kt('hours'), size: 3600 },
    { key: 'm', label: () => kt('minutes'), size: 60 },
    { key: 's', label: () => kt('seconds'), size: 1 },
] as const;
// Days count up without a ceiling; the others wrap into the unit above
const value = (size: number) =>
    size === 86400
        ? Math.floor(total.value / 86400)
        : Math.floor((total.value % (size === 3600 ? 86400 : size === 60 ? 3600 : 60)) / size);
function bump(size: number, n: number) {
    total.value = Math.max(0, Math.min(maxSec.value, total.value + n * size));
}
const STEPS = [-10, -1, 1, 10] as const;
const ok = computed(() => total.value >= minSec.value && total.value <= maxSec.value);

function done() {
    if (!ok.value) return;
    emit('pick', total.value / 60);
    open.value = false;
}
</script>

<template>
    <M3Dialog v-model="open" :title="title">
        <div class="units">
            <div v-for="u in UNITS" :key="u.key" class="row">
                <span class="lbl">{{ u.label() }}</span>
                <span class="steps">
                    <template v-for="n in STEPS" :key="n">
                        <b v-if="n === 1" class="val">{{ value(u.size) }}</b>
                        <!-- ±1 a circle, ±10 a scalloped cookie; minus in a quiet tone, plus in the accent -->
                        <button
                            type="button"
                            class="step"
                            :class="[n > 0 ? 'plus' : 'minus', { ten: Math.abs(n) === 10 }]"
                            :aria-label="
                                kt(n > 0 ? 'addAmount' : 'removeAmount', `${Math.abs(n)} ${u.label().toLowerCase()}`)
                            "
                            :disabled="n < 0 ? total <= 0 : total >= maxSec"
                            @click="bump(u.size, n)"
                        >
                            <M3Shape v-if="Math.abs(n) === 10" kind="cookie" size="100%" class="bg" fill="var(--bg)" />
                            <span class="txt">{{ n > 0 ? `+${n}` : `−${-n}` }}</span>
                        </button>
                    </template>
                </span>
            </div>
        </div>
        <p class="total">
            <Icon name="timer" :size="20" /> {{ total > 0 ? minutesLabel(total / 60) : kt('pickDuration') }}
        </p>
        <p v-if="total > 0 && !ok" class="muted small bad">
            {{ total > maxSec ? kt('atMost', minutesLabel(max)) : kt('atLeast', minutesLabel(min)) }}
        </p>
        <template #actions>
            <button type="button" class="btn btn-text st" @click="open = false">{{ kt('cancel') }}</button>
            <button type="button" class="btn btn-filled st" :disabled="!ok" @click="done">{{ action }}</button>
        </template>
    </M3Dialog>
</template>

<style scoped>
.units {
    display: flex;
    flex-direction: column;
    gap: 8px;
}
.row {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 56px;
    padding: 0 8px 0 16px;
    border-radius: 12px;
    background: var(--sch);
}
.lbl {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 15px;
}
.steps {
    display: flex;
    align-items: center;
    gap: 2px;
    flex: none;
}
.step {
    --bg: var(--schh);
    --ink: var(--on-surface);
    position: relative;
    display: grid;
    place-items: center;
    width: 32px;
    height: 32px;
    padding: 0;
    border: none;
    border-radius: 50%;
    background: var(--bg);
    color: var(--ink);
    font: inherit;
    font-size: 13px;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    cursor: pointer;
    transition: scale 0.25s cubic-bezier(0.34, 1.56, 0.64, 1);
}
.step.plus {
    --bg: var(--primary);
    --ink: var(--on-primary);
}
.step.minus {
    --bg: var(--secc);
    --ink: var(--on-secc);
}
/* ±10: the cookie shape itself is the button (no round background) */
.step.ten {
    width: 40px;
    height: 40px;
    background: none;
}
.step > * {
    grid-area: 1 / 1;
}
.step .bg {
    width: 100%;
    height: 100%;
    transition: rotate 0.45s cubic-bezier(0.34, 1.56, 0.64, 1);
}
.step .txt {
    position: relative;
}
.step:active:not(:disabled) {
    scale: 0.88;
}
/* Pressed: the cookie turns a little, like a dial */
.step.ten:active:not(:disabled) .bg {
    rotate: 40deg;
}
.step:disabled {
    opacity: 0.38;
    cursor: default;
}
.val {
    min-width: 30px;
    text-align: center;
    font-variant-numeric: tabular-nums;
}
.total {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 16px 0 0;
    font-size: 18px;
    font-weight: 600;
    color: var(--primary);
}
.bad {
    margin: 4px 0 0;
    color: var(--error);
}
@media (max-width: 380px) {
    .row {
        padding-left: 12px;
    }
    .step {
        width: 30px;
        height: 30px;
    }
    .step.ten {
        width: 36px;
        height: 36px;
    }
}
</style>
