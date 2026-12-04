<script setup lang="ts">
// Settings → General → App: installing it (the browser's prompt kept by lib/pwa.ts, or how to on
// iOS) and how updates come. Checking and reloading for an update are in AboutCard.
import Icon from './Icon.vue';
import { kitApp } from '../lib/kitConfig';
import { kt } from '../lib/kitText';
import { canInstall, install, installed, isIOS, updateMessage } from '../lib/pwa';

const app = kitApp();
</script>

<template>
    <section class="card">
        <div class="card-head">
            <Icon name="download" />
            <h2>{{ kt('appCard') }}</h2>
        </div>
        <div class="setting">
            <div class="grow">
                <div>{{ kt('install') }}</div>
                <div class="muted small">
                    {{
                        installed
                            ? kt('installDone')
                            : canInstall
                              ? kt('installReady')
                              : isIOS
                                ? kt('installIos')
                                : kt('installMenu')
                    }}
                </div>
            </div>
            <button v-if="canInstall" type="button" class="btn btn-filled st" @click="install">
                <Icon name="download" :size="18" /> {{ kt('installNamed', app.name) }}
            </button>
        </div>
        <div class="setting">
            <div class="grow">
                <div>{{ kt('updates') }}</div>
                <div class="muted small" aria-live="polite">{{ updateMessage || kt('updatesAuto', app.name) }}</div>
            </div>
        </div>
        <slot />
    </section>
</template>

<style scoped src="./settingRows.css"></style>
