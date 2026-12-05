<script setup lang="ts">
// Settings → General, the last card: the app's name and version, the kit's version (both put in at
// build time, lib/version.ts) and the update line: "Up to date." or "Update ready." with Reload, and
// Check, which asks the service worker for a new version (lib/pwa.ts). An app given an updater at
// install (`updates`, lib/appUpdate.ts: a native shell's releases) checks with it instead, once when
// the card opens and on Check, and offers Install for a newer version or Open releases when the
// source can't be read from the app. `version` (off by default) shows another version than the
// build's: Roundbar's, read from its Go service. The default slot adds rows at the end (credits).
import { computed, onMounted, ref } from 'vue';
import AppMark from './AppMark.vue';
import Icon from './Icon.vue';
import { kitApp } from '../lib/kitConfig';
import { kt } from '../lib/kitText';
import { appVersion, kitVersion } from '../lib/version';
import { applyUpdate, checkForUpdate, updateAvailable, updateChecking } from '../lib/pwa';
import { appUpdate, appUpdater, checkAppUpdate, installAppUpdate, openAppUpdatePage } from '../lib/appUpdate';

const props = defineProps<{ version?: string }>();
const app = kitApp();
const native = appUpdater() !== null;
const failed = ref(false);
const found = computed(() => appUpdate.found);
const nativeStatus = computed(() => {
    if (appUpdate.checking) return kt('aboutChecking');
    if (failed.value) return kt('updateCheckFailed');
    const f = found.value;
    if (!f) return '';
    if (f.state === 'available') return kt('aboutUpdateOut', f.version);
    if (f.state === 'unreachable') return kt('aboutUnreachable');
    return kt('aboutUpToDate');
});
const status = computed(() =>
    native
        ? nativeStatus.value
        : updateChecking.value
          ? kt('aboutChecking')
          : updateAvailable.value
            ? kt('aboutUpdateReady')
            : kt('aboutUpToDate')
);
const checking = computed(() => (native ? appUpdate.checking : updateChecking.value));

async function check() {
    if (!native) return checkForUpdate();
    failed.value = false;
    try {
        await checkAppUpdate();
    } catch {
        failed.value = true;
    }
}

onMounted(() => {
    if (native && !appUpdate.found && !appUpdate.checking) void check();
});
</script>

<template>
    <section class="card">
        <div class="card-head">
            <Icon name="info" />
            <h2>{{ kt('about') }}</h2>
        </div>
        <div class="setting who">
            <AppMark :size="40" />
            <div class="grow">
                <div>{{ app.name }}</div>
                <div class="muted small">{{ kt('aboutVersion', props.version || appVersion()) }}</div>
            </div>
        </div>
        <div class="setting">
            <div class="grow">
                <div>{{ kt('aboutKit') }}</div>
                <div class="muted small">@beedywool/kit {{ kitVersion() }}</div>
            </div>
        </div>
        <div class="setting">
            <div class="grow">
                <div>{{ kt('updates') }}</div>
                <div class="muted small" role="status">{{ status }}</div>
            </div>
            <div class="acts">
                <template v-if="native">
                    <button
                        v-if="found?.state === 'available'"
                        type="button"
                        class="btn btn-filled st"
                        :disabled="appUpdate.installing"
                        @click="installAppUpdate"
                    >
                        <Icon name="download" :size="18" /> {{ kt('aboutInstall') }}
                    </button>
                    <button
                        v-else-if="found?.state === 'unreachable' && found.page"
                        type="button"
                        class="btn btn-filled st"
                        @click="openAppUpdatePage"
                    >
                        <Icon name="external" :size="18" /> {{ kt('aboutOpenReleases') }}
                    </button>
                </template>
                <button v-else-if="updateAvailable" type="button" class="btn btn-filled st" @click="applyUpdate">
                    <Icon name="update" :size="18" /> {{ kt('aboutReload') }}
                </button>
                <button type="button" class="btn btn-tonal st" :disabled="checking" @click="check">
                    <Icon name="reset" :size="18" /> {{ kt('aboutCheck') }}
                </button>
            </div>
        </div>
        <slot />
    </section>
</template>

<style scoped src="./settingRows.css"></style>
