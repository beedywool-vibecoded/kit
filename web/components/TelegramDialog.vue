<script setup lang="ts">
// Signing a Telegram user account in, once: the phone number, then the code Telegram sends (in the
// Telegram app, or by SMS), then the password when two-step verification is on. Each step folds in
// under the previous one. The session stays sealed on the server and is never sent here; a sign-in
// left half-way expires there after ten minutes.
import { computed, nextTick, ref, watch } from 'vue';
import Icon from './Icon.vue';
import M3Dialog from './M3Dialog.vue';
import M3Reveal from './M3Reveal.vue';
import ShapeLoader from './ShapeLoader.vue';
import { ApiError } from '../lib/api';
import { loadStorage, telegramCode, telegramPassword, telegramSignIn } from '../lib/storage';
import { toast, toastError } from '../lib/ui';
import { kt } from '../lib/kitText';

const open = defineModel<boolean>({ required: true });

const step = ref<'phone' | 'code' | 'password'>('phone');
const phone = ref('');
const code = ref('');
const password = ref('');
const viaApp = ref(true);
const hint = ref('');
const busy = ref(false);
const codeEl = ref<HTMLInputElement>();
const passwordEl = ref<HTMLInputElement>();

watch(open, (o) => {
    if (!o) return;
    step.value = 'phone';
    code.value = '';
    password.value = '';
    hint.value = '';
});

// The code field arrives folded open: focus it once the motion settled
const focus = (el: typeof codeEl) => void nextTick(() => setTimeout(() => el.value?.focus(), 320));

const canGo = computed(() =>
    step.value === 'phone'
        ? phone.value.replace(/\D/g, '').length >= 6
        : step.value === 'code'
          ? code.value.replace(/\D/g, '').length >= 4
          : password.value.length > 0
);

async function next() {
    if (busy.value || !canGo.value) return;
    busy.value = true;
    try {
        if (step.value === 'phone') {
            const r = await telegramCode(phone.value);
            if (r.step === 'code') viaApp.value = r.viaApp;
            step.value = 'code';
            focus(codeEl);
            return;
        }
        const r = step.value === 'code' ? await telegramSignIn(code.value) : await telegramPassword(password.value);
        if (r.step === 'password') {
            hint.value = r.hint;
            step.value = 'password';
            focus(passwordEl);
            return;
        }
        if (r.step === 'done') {
            await loadStorage();
            toast(kt('tgConnected', r.telegram?.name ?? ''));
            open.value = false;
        }
    } catch (e) {
        // The sign-in expired on the server: start again from the number
        if (e instanceof ApiError && (e.code === 'telegram_login_gone' || e.code === 'telegram_code_expired')) {
            step.value = 'phone';
            code.value = '';
            password.value = '';
        }
        toastError(e);
    } finally {
        busy.value = false;
    }
}

function changeNumber() {
    step.value = 'phone';
    code.value = '';
    password.value = '';
}
</script>

<template>
    <M3Dialog v-model="open" :title="kt('storageConnect', 'Telegram')">
        <form class="form" @submit.prevent="next">
            <p class="intro small">{{ kt('tgIntro') }}</p>

            <label class="tf">
                <span class="lbl">{{ kt('tgPhone') }}</span>
                <input
                    v-model="phone"
                    type="tel"
                    inputmode="tel"
                    autocomplete="tel"
                    placeholder="+33 6 12 34 56 78"
                    :readonly="step !== 'phone'"
                />
            </label>

            <M3Reveal :show="step !== 'phone'">
                <div class="stack">
                    <label class="tf">
                        <span class="lbl">{{ kt('tgCode') }}</span>
                        <input
                            ref="codeEl"
                            v-model="code"
                            inputmode="numeric"
                            autocomplete="one-time-code"
                            maxlength="12"
                            :readonly="step === 'password'"
                        />
                    </label>
                    <p class="muted small hint">
                        {{ kt(viaApp ? 'tgSentApp' : 'tgSentSms') }}
                        <button type="button" class="link st" @click="changeNumber">{{ kt('tgChangeNumber') }}</button>
                    </p>
                </div>
            </M3Reveal>

            <M3Reveal :show="step === 'password'">
                <div class="stack">
                    <label class="tf">
                        <span class="lbl">{{ kt('tgPassword') }}</span>
                        <input ref="passwordEl" v-model="password" type="password" autocomplete="current-password" />
                    </label>
                    <p class="muted small hint">{{ kt('tgTwoStep', hint) }}</p>
                </div>
            </M3Reveal>

            <button type="submit" hidden />
        </form>
        <template #actions>
            <span class="spacer" />
            <button type="button" class="btn btn-text st" @click="open = false">{{ kt('cancel') }}</button>
            <button type="button" class="btn btn-filled st" :disabled="busy || !canGo" @click="next">
                <ShapeLoader v-if="busy" small :label="kt(step === 'phone' ? 'sending' : 'signingIn')" />
                <Icon v-else :name="step === 'phone' ? 'send' : 'key'" :size="18" />
                {{ kt(step === 'phone' ? 'tgSendCode' : 'signIn') }}
            </button>
        </template>
    </M3Dialog>
</template>

<style scoped>
.form,
.stack {
    display: flex;
    flex-direction: column;
}
/* What was folded away leaves no gap: each step carries its own space above */
.stack {
    gap: 14px;
    padding-top: 14px;
}
.intro {
    margin: 0 0 14px;
    color: var(--on-sv);
}
.link {
    padding: 0;
    border: none;
    background: none;
    color: var(--primary);
    font: inherit;
    font-weight: 500;
    cursor: pointer;
}
.hint {
    margin: -8px 0 0;
}
</style>
