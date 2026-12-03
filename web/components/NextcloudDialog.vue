<script setup lang="ts">
// Connecting a Nextcloud (Login Flow v2): the person types their server's address, signs in on
// Nextcloud's own page in a popup (a page the Launcher's frame can't show), and this dialog waits while
// the server polls Nextcloud for the app password. The popup is opened in the click itself, before the
// server answers, so no blocker stops it; when it was stopped all the same, a link opens the page.
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import Icon from './Icon.vue';
import M3Dialog from './M3Dialog.vue';
import M3Reveal from './M3Reveal.vue';
import ShapeLoader from './ShapeLoader.vue';
import { loadStorage, nextcloudCancel, nextcloudFlow, nextcloudStart } from '../lib/storage';
import { toast, toastError } from '../lib/ui';
import { kt } from '../lib/kitText';

const open = defineModel<boolean>({ required: true });

const server = ref('');
const step = ref<'address' | 'waiting'>('address');
const login = ref('');
const busy = ref(false);
let popup: Window | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;

const canGo = computed(() => server.value.trim().length > 3);

function stopWaiting() {
    clearTimeout(timer);
    timer = undefined;
    try {
        popup?.close();
    } catch {
        // already gone
    }
    popup = null;
}

watch(open, (o) => {
    if (o) {
        step.value = 'address';
        login.value = '';
        return;
    }
    // Closed while waiting: the server stops polling too
    if (step.value === 'waiting') void nextcloudCancel().catch(() => undefined);
    stopWaiting();
    step.value = 'address';
});

onBeforeUnmount(stopWaiting);

async function start() {
    if (busy.value || !canGo.value) return;
    busy.value = true;
    popup = window.open('', 'storage-nextcloud', 'popup,width=520,height=700');
    try {
        const r = await nextcloudStart(server.value);
        login.value = r.login;
        if (popup) popup.location.href = r.login;
        step.value = 'waiting';
        poll();
    } catch (e) {
        stopWaiting();
        toastError(e);
    } finally {
        busy.value = false;
    }
}

function poll() {
    timer = setTimeout(async () => {
        if (!open.value || step.value !== 'waiting') return;
        try {
            const f = await nextcloudFlow();
            if (f.state === 'done') {
                stopWaiting();
                step.value = 'address';
                await loadStorage();
                toast(kt('ncConnected', f.nextcloud?.name ?? ''));
                open.value = false;
                return;
            }
            if (f.state !== 'waiting') {
                stopWaiting();
                step.value = 'address';
                toast(f.state === 'failed' ? f.detail : kt('ncExpired'), true);
                return;
            }
        } catch {
            // A hiccup on the way: the next poll tells
        }
        poll();
    }, 2000);
}

function changeAddress() {
    void nextcloudCancel().catch(() => undefined);
    stopWaiting();
    step.value = 'address';
}
</script>

<template>
    <M3Dialog v-model="open" :title="kt('storageConnect', 'Nextcloud')">
        <form class="form" @submit.prevent="start">
            <p class="intro small">{{ kt('ncIntro') }}</p>

            <label class="tf">
                <span class="lbl">{{ kt('ncServer') }}</span>
                <input
                    v-model="server"
                    type="url"
                    inputmode="url"
                    autocomplete="url"
                    autocapitalize="off"
                    spellcheck="false"
                    placeholder="cloud.example.com"
                    :readonly="step !== 'address'"
                />
            </label>

            <M3Reveal :show="step === 'waiting'">
                <div class="stack">
                    <div class="wait">
                        <ShapeLoader small :label="kt('ncWaitingShort')" />
                        <span>{{ kt('ncWaiting') }}</span>
                    </div>
                    <p class="muted small hint">
                        <a class="link" :href="login" target="_blank" rel="noopener">{{ kt('ncOpenPage') }}</a>
                        ·
                        <button type="button" class="link st" @click="changeAddress">
                            {{ kt('ncChangeAddress') }}
                        </button>
                    </p>
                </div>
            </M3Reveal>

            <button type="submit" hidden />
        </form>
        <template #actions>
            <span class="spacer" />
            <button type="button" class="btn btn-text st" @click="open = false">{{ kt('cancel') }}</button>
            <button
                v-if="step === 'address'"
                type="button"
                class="btn btn-filled st"
                :disabled="busy || !canGo"
                @click="start"
            >
                <ShapeLoader v-if="busy" small :label="kt('opening')" />
                <Icon v-else name="external" :size="18" />
                {{ kt('signIn') }}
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
/* What was folded away leaves no gap: the waiting step carries its own space above */
.stack {
    gap: 14px;
    padding-top: 14px;
}
.intro {
    margin: 0 0 14px;
    color: var(--on-sv);
}
.wait {
    display: flex;
    align-items: center;
    gap: 12px;
}
.link {
    padding: 0;
    border: none;
    background: none;
    color: var(--primary);
    font: inherit;
    font-weight: 500;
    text-decoration: none;
    cursor: pointer;
}
.hint {
    margin: 0;
}
</style>
