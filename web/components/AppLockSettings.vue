<script setup lang="ts">
// App lock settings: PIN, how long the app may stay in the background, device biometrics.
// Used in Settings (and on a public link page, Lock's keyholder page). Every word is kitText's
// (lock*), so an app shortens or translates them without touching this file.
import CustomChoice from './CustomChoice.vue';
import { ref } from 'vue';
import Icon from './Icon.vue';
import M3Switch from './M3Switch.vue';
import SetPinDialog from './SetPinDialog.vue';
import { confirmDelete } from '../lib/confirm';
import { kitApp } from '../lib/kitConfig';
import { kt } from '../lib/kitText';
import {
    appLock,
    biometricsAvailable,
    disableBiometrics,
    enableBiometrics,
    lockNow,
    removePin,
    setLockAfter,
    type LockAfter,
} from '../lib/applock';
import { toast } from '../lib/ui';

const app = kitApp();

const pinOpen = ref(false);
const AFTER: { s: LockAfter; label: () => string }[] = [
    { s: 0, label: () => kt('lockImmediately') },
    { s: 60, label: () => kt('unitMinutes', '1') },
    { s: 300, label: () => kt('unitMinutes', '5') },
    { s: 900, label: () => kt('unitMinutes', '15') },
];

async function remove() {
    if (!(await confirmDelete(kt('lockTheAppLock'), kt('lockOpensWithoutPin', app.name), kt('lockTurnOff')))) return;
    removePin();
    toast(kt('lockOff'));
}

async function setBiometrics(on: boolean) {
    if (!on) {
        disableBiometrics();
        return;
    }
    try {
        if (await enableBiometrics()) toast(kt('lockBiometricsOn'));
    } catch {
        toast(kt('lockBiometricsFailed'), true);
    }
}
</script>

<template>
    <div class="applock">
        <div class="setting">
            <div class="grow">
                <div>{{ kt('lockPin') }}</div>
                <div class="muted small">
                    {{ appLock.enabled ? kt('lockPinOnHint', app.name) : kt('lockPinOffHint', app.name) }}
                </div>
            </div>
            <template v-if="appLock.enabled">
                <button type="button" class="btn btn-tonal st" @click="pinOpen = true">
                    <Icon name="pin" :size="18" /> {{ kt('lockChangePin') }}
                </button>
                <button type="button" class="btn btn-text st" @click="remove">{{ kt('lockTurnOff') }}</button>
            </template>
            <button v-else type="button" class="btn btn-filled st" @click="pinOpen = true">
                <Icon name="pin" :size="18" /> {{ kt('lockSetPin') }}
            </button>
        </div>
        <div class="setting col">
            <div>
                <div>{{ kt('lockAfter') }}</div>
                <div class="muted small">{{ kt('lockAfterHint') }}</div>
            </div>
            <div class="segmented" role="radiogroup" :aria-label="kt('lockAfter')">
                <button
                    v-for="a in AFTER"
                    :key="a.s"
                    type="button"
                    role="radio"
                    class="st"
                    :class="{ on: appLock.after === a.s }"
                    :aria-checked="appLock.after === a.s"
                    :disabled="!appLock.enabled"
                    @click="setLockAfter(a.s)"
                >
                    {{ a.label() }}
                </button>
                <CustomChoice
                    :model-value="appLock.after"
                    :presets="AFTER.map((a) => a.s)"
                    unit="s"
                    :min="1"
                    :max="86400"
                    :title="kt('lockAfter')"
                    :disabled="!appLock.enabled"
                    @update:model-value="(s) => s !== null && setLockAfter(s)"
                />
            </div>
        </div>
        <label v-if="biometricsAvailable" class="sw st" :class="{ off: !appLock.enabled }">
            <Icon name="fingerprint" :size="22" />
            <span class="grow">
                <span class="t">{{ kt('lockUnlockBiometrics') }}</span>
                <span class="muted small">{{ kt('lockBiometricsHint') }}</span>
            </span>
            <M3Switch
                :model-value="appLock.biometrics"
                :label="kt('lockUnlockBiometrics')"
                :disabled="!appLock.enabled"
                @update:model-value="setBiometrics"
            />
        </label>
        <div v-if="appLock.enabled" class="setting">
            <div class="grow">
                <div>{{ kt('lockNow') }}</div>
                <div class="muted small">{{ kt('lockNowHint', app.name) }}</div>
            </div>
            <button type="button" class="btn btn-tonal st" @click="lockNow">
                <Icon name="lock" :size="18" /> {{ kt('lockNow') }}
            </button>
        </div>
        <SetPinDialog v-model="pinOpen" :change="appLock.enabled" />
    </div>
</template>

<style scoped>
.setting {
    display: flex;
    align-items: center;
    gap: 12px 16px;
    padding: 14px 0;
    border-top: 1px solid var(--sch);
    flex-wrap: wrap;
}
.setting:first-child {
    border-top: none;
    padding-top: 4px;
}
.setting.col {
    flex-direction: column;
    align-items: stretch;
}
.setting > .grow {
    flex: 1 1 240px;
}
.sw {
    display: flex;
    align-items: center;
    gap: 14px;
    min-height: 64px;
    margin: 4px 0 10px;
    padding: 10px 16px;
    border-radius: 16px;
    background: var(--sch);
    color: var(--on-sv);
    cursor: pointer;
}
.sw.off {
    opacity: 0.6;
    cursor: default;
}
.sw .grow {
    flex: 1;
    min-width: 0;
}
.sw .grow > * {
    display: block;
}
.t {
    color: var(--on-surface);
    font-size: 15px;
}
</style>
