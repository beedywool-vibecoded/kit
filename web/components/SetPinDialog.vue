<script setup lang="ts">
// Choose the app lock PIN: 4 to 8 digits, typed twice
import { computed, ref, watch } from 'vue';
import M3Dialog from './M3Dialog.vue';
import { validPin } from '../lib/pin';
import { setPin } from '../lib/applock';
import { kt } from '../lib/kitText';
import { toast, toastError } from '../lib/ui';

const open = defineModel<boolean>({ required: true });
const props = defineProps<{ change?: boolean }>();
const emit = defineEmits<{ saved: [] }>();

const pin = ref('');
const again = ref('');
const busy = ref(false);
watch(open, (v) => {
    if (!v) return;
    pin.value = '';
    again.value = '';
});
const digits = (v: string) => v.replace(/\D/g, '').slice(0, 8);
const mismatch = computed(
    () => again.value.length >= pin.value.length && again.value !== pin.value && again.value.length > 0
);
const valid = computed(() => validPin(pin.value) && pin.value === again.value);

async function save() {
    if (!valid.value) return;
    busy.value = true;
    const changing = props.change;
    try {
        await setPin(pin.value);
        toast(changing ? kt('lockPinChanged') : kt('lockOn'));
        emit('saved');
        open.value = false;
    } catch (e) {
        toastError(e);
    } finally {
        busy.value = false;
    }
}
</script>

<template>
    <M3Dialog v-model="open" :title="change ? kt('lockChangePin') : kt('lockSetPin')">
        <form id="pin" class="form" @submit.prevent="save">
            <p class="muted small note">{{ kt('lockPinNote') }}</p>
            <label class="tf">
                <span class="lbl">{{ kt('lockPin') }}</span>
                <input
                    :value="pin"
                    type="password"
                    inputmode="numeric"
                    autocomplete="new-password"
                    maxlength="8"
                    required
                    @input="pin = digits(($event.target as HTMLInputElement).value)"
                />
            </label>
            <label class="tf" :class="{ bad: mismatch }">
                <span class="lbl">{{ mismatch ? kt('lockPinsDiffer') : kt('lockPinAgain') }}</span>
                <input
                    :value="again"
                    type="password"
                    inputmode="numeric"
                    autocomplete="new-password"
                    maxlength="8"
                    required
                    @input="again = digits(($event.target as HTMLInputElement).value)"
                />
            </label>
        </form>
        <template #actions>
            <button type="button" class="btn btn-text st" @click="open = false">{{ kt('cancel') }}</button>
            <button type="submit" form="pin" class="btn btn-filled st" :disabled="busy || !valid">
                {{ kt('lockSavePin') }}
            </button>
        </template>
    </M3Dialog>
</template>

<style scoped>
.form {
    display: flex;
    flex-direction: column;
    gap: 12px;
}
.note {
    margin: 0;
}
.tf input {
    letter-spacing: 0.3em;
}
.tf.bad {
    border-bottom-color: var(--error);
}
.tf.bad .lbl {
    color: var(--error);
}
</style>
