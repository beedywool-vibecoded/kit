<script setup lang="ts">
// Settings → General, the last card: the app's name and version, the kit's version (both put in at
// build time, lib/version.ts) and the update line: "Up to date." or "Update ready." with Reload, and
// Check, which asks the service worker for a new version (lib/pwa.ts).
import { computed } from 'vue';
import AppMark from './AppMark.vue';
import Icon from './Icon.vue';
import { kitApp } from '../lib/kitConfig';
import { kt } from '../lib/kitText';
import { appVersion, kitVersion } from '../lib/version';
import { applyUpdate, checkForUpdate, updateAvailable, updateChecking } from '../lib/pwa';

const app = kitApp();
const status = computed(() =>
    updateChecking.value ? kt('aboutChecking') : updateAvailable.value ? kt('aboutUpdateReady') : kt('aboutUpToDate')
);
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
                <div class="muted small">{{ kt('aboutVersion', appVersion()) }}</div>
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
                <button v-if="updateAvailable" type="button" class="btn btn-filled st" @click="applyUpdate">
                    <Icon name="update" :size="18" /> {{ kt('aboutReload') }}
                </button>
                <button type="button" class="btn btn-tonal st" :disabled="updateChecking" @click="checkForUpdate">
                    <Icon name="reset" :size="18" /> {{ kt('aboutCheck') }}
                </button>
            </div>
        </div>
        <slot />
    </section>
</template>

<style scoped src="./settingRows.css"></style>
