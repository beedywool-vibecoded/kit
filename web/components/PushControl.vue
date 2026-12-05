<script setup lang="ts">
// Notifications for this device: on/off, "Show details" and a test. `base` is '/push' for the
// signed-in account (or another base for a public page with its own push routes, Lock's
// /k/<token>/push). `about` says what they are for in this app ("New photos, comments and
// reactions in shared albums."), `detailsHint` what "Show details" adds when on; the other words
// are kitText's (push*). `detailsDefault`: "Show details" starts on for a device that hasn't
// subscribed yet (shown so before the first subscribe, and sent with it); the server's answer wins
// once it knows the device.
import { computed, onMounted, reactive } from 'vue';
import { api, post, put } from '../lib/api';
import { kitApp } from '../lib/kitConfig';
import { kt } from '../lib/kitText';
import Icon from './Icon.vue';
import SwitchRow from './SwitchRow.vue';
import { pushNeedsInstall, pushSupported, usePush } from '../lib/push';

const props = defineProps<{
    base: string;
    public?: boolean;
    about?: string;
    detailsHint?: string;
    detailsDefault?: boolean;
}>();
const app = kitApp();
const { state, refresh, setOn, setDetails, test } = usePush(props.base, {
    quiet401: props.public,
    detailsDefault: props.detailsDefault,
});
onMounted(refresh);

// Linked from the Launcher (lib/launcherLink.ts, launcher docs/notifications.md): this account's
// notifications go through it, so this card only keeps "Show details" and a test
const relay = reactive({ linked: false, details: false, busy: false, message: '', error: '' });
onMounted(async () => {
    if (props.public) return;
    try {
        Object.assign(relay, await api<{ linked: boolean; details: boolean }>(`${props.base}/launcher`));
    } catch {
        /* older server, or offline: the card stays as it is */
    }
});
async function relayRun(fn: () => Promise<void>) {
    relay.busy = true;
    relay.error = '';
    try {
        await fn();
    } catch (e) {
        relay.error = e instanceof Error ? e.message : String(e);
    } finally {
        relay.busy = false;
    }
}
const setRelayDetails = (v: boolean) =>
    relayRun(async () => {
        relay.details = (await put<{ details: boolean }>(`${props.base}/launcher`, { details: v })).details;
    });
const relayTest = () =>
    relayRun(async () => {
        await post(`${props.base}/launcher/test`, {});
        relay.message = kt('pushLauncherTestSent');
    });

// Inside the Launcher (any frame) the browser won't let the page ask for notifications, and shows
// them as blocked: they are turned on with the app opened on its own, at this same page
const framed = typeof window !== 'undefined' && window.self !== window.top;
const ownPage = typeof window !== 'undefined' ? location.href : '';
const available = computed(() => pushSupported && !framed && state.permission !== 'denied');
const hint = computed(() => {
    if (!pushSupported) return pushNeedsInstall() ? kt('pushIos', app.name) : kt('pushNotHere');
    if (framed) return kt('pushInLauncher', app.name);
    if (state.permission === 'denied') return kt('pushDenied');
    if (state.on) return kt('pushOnHere');
    return props.about ?? kt('pushAbout');
});
const detailsLine = (on: boolean) => (on ? (props.detailsHint ?? kt('pushDetailsOn')) : kt('pushDetailsOff', app.name));
</script>

<template>
    <div class="push">
        <template v-if="relay.linked">
            <div class="linked">
                <SwitchRow
                    :model-value="relay.details"
                    icon="list"
                    :label="kt('pushDetails')"
                    :hint="detailsLine(relay.details)"
                    :disabled="relay.busy"
                    @update:model-value="setRelayDetails"
                />
            </div>
            <div class="setting">
                <div class="grow">
                    <div>{{ kt('pushViaLauncher') }}</div>
                    <div class="muted small">
                        {{ relay.message || kt('pushViaLauncherHint') }}
                    </div>
                </div>
                <button type="button" class="btn btn-tonal st" :disabled="relay.busy" @click="relayTest">
                    <Icon name="send" :size="18" /> {{ kt('pushSendTest') }}
                </button>
            </div>
            <p v-if="relay.error" class="notice bad" role="alert"><Icon name="alert" :size="18" /> {{ relay.error }}</p>
        </template>
        <!-- In the Launcher the switch can't ask for permission: a link opens the app's own page -->
        <div v-else-if="framed" class="setting">
            <div class="grow">
                <div>{{ kt('pushTitle') }}</div>
                <div class="muted small">{{ hint }}</div>
                <a :href="ownPage" target="_blank" rel="noopener" class="btn btn-tonal st turn-on"
                    ><Icon name="external" :size="18" /> {{ kt('pushTurnOn') }}</a
                >
            </div>
        </div>
        <template v-else>
            <div class="linked">
                <SwitchRow
                    :model-value="state.on"
                    icon="bell"
                    :label="kt('pushTitle')"
                    :hint="hint"
                    :disabled="!available || state.busy || !state.ready"
                    @update:model-value="setOn"
                />
                <SwitchRow
                    :model-value="state.details"
                    icon="list"
                    :label="kt('pushDetails')"
                    :hint="detailsLine(state.details)"
                    :disabled="!available || state.busy || !state.ready"
                    @update:model-value="setDetails"
                />
            </div>
            <div class="setting">
                <div class="grow">
                    <div>{{ kt('pushTest') }}</div>
                    <div class="muted small">{{ state.message || kt('pushTestHint') }}</div>
                </div>
                <button type="button" class="btn btn-tonal st" :disabled="!state.on || state.busy" @click="test">
                    <Icon name="send" :size="18" /> {{ kt('pushSendTest') }}
                </button>
            </div>
        </template>
        <p v-if="state.error && !relay.linked" class="notice bad" role="alert">
            <Icon name="alert" :size="18" /> {{ state.error }}
        </p>
    </div>
</template>

<style scoped>
.turn-on {
    margin-top: 10px;
}
.setting {
    display: flex;
    align-items: center;
    gap: 16px;
    padding: 14px 0;
    border-top: 1px solid var(--sch);
    flex-wrap: wrap;
}
.push > .setting:first-child {
    border-top: none;
    padding-top: 4px;
}
.linked + .setting {
    margin-top: 14px;
}
.setting > .grow {
    flex: 1 1 240px;
}
.notice {
    display: flex;
    gap: 10px;
    align-items: center;
    margin: 4px 0 0;
    padding: 12px 14px;
    border-radius: 12px;
    background: var(--ec);
    color: var(--on-ec);
}
</style>
