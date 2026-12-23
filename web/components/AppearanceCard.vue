<script setup lang="ts">
// Settings → General → Appearance: Light, Dark or System, the seed color, and (an app with media)
// side by side and the viewer's strip. Read-only while the Launcher shares its theme (lib/theme.ts `external`). `seedRow: false`
// leaves the seed color out, for an app whose colors come from elsewhere (Roundbar: the device's).
import Icon from './Icon.vue';
import SideBySideSetting from './SideBySideSetting.vue';
import ViewerStripSetting from './ViewerStripSetting.vue';
import { SEEDS, external, mode, seed, type ThemeMode } from '../lib/theme';
import { kt, type KitTextKey } from '../lib/kitText';

withDefaults(defineProps<{ media?: boolean; seedRow?: boolean }>(), { media: false, seedRow: true });

const MODES: { id: ThemeMode; label: KitTextKey; icon: 'sun' | 'moon' | 'devices' }[] = [
    { id: 'light', label: 'themeLight', icon: 'sun' },
    { id: 'dark', label: 'themeDark', icon: 'moon' },
    { id: 'system', label: 'themeSystem', icon: 'devices' },
];
const isSeed = (hex: string) => seed.value.toLowerCase() === hex.toLowerCase();
</script>

<template>
    <section class="card">
        <div class="card-head">
            <Icon name="palette" />
            <h2>{{ kt('appearance') }}</h2>
        </div>
        <p v-if="external" class="ext-note small" role="status">{{ kt('themeByLauncher') }}</p>
        <div class="setting">
            <div class="grow">
                <div>{{ kt('theme') }}</div>
                <div class="muted small">{{ kt('themeSaved') }}</div>
            </div>
            <div
                :inert="Boolean(external)"
                :class="{ 'ext-off': external }"
                class="segmented"
                role="radiogroup"
                :aria-label="kt('theme')"
            >
                <button
                    v-for="m in MODES"
                    :key="m.id"
                    type="button"
                    role="radio"
                    class="st"
                    :class="{ on: mode === m.id }"
                    :aria-checked="mode === m.id"
                    @click="mode = m.id"
                >
                    <Icon :name="m.icon" :size="18" /> {{ kt(m.label) }}
                </button>
            </div>
        </div>
        <div v-if="seedRow" class="setting col">
            <div>
                <div>{{ kt('seedColor') }}</div>
                <div class="muted small">{{ kt('seedColorHint') }}</div>
            </div>
            <div
                :inert="Boolean(external)"
                :class="{ 'ext-off': external }"
                class="seeds"
                role="radiogroup"
                :aria-label="kt('seedColor')"
            >
                <button
                    v-for="s in SEEDS"
                    :key="s.hex"
                    v-tip="s.name"
                    type="button"
                    role="radio"
                    class="seed st"
                    :class="{ on: isSeed(s.hex) }"
                    :aria-checked="isSeed(s.hex)"
                    :aria-label="s.name"
                    :style="{ background: s.hex }"
                    @click="seed = s.hex"
                >
                    <Icon v-if="isSeed(s.hex)" name="check" :size="20" />
                </button>
            </div>
        </div>
        <SideBySideSetting v-if="media" />
        <ViewerStripSetting v-if="media" />
        <slot />
    </section>
</template>

<style scoped src="./settingRows.css"></style>
<style scoped>
.seeds {
    display: flex;
    flex-wrap: wrap;
    gap: 12px;
}
.seed {
    width: 44px;
    height: 44px;
    border-radius: 22px;
    border: none;
    padding: 0;
    color: #fff;
    display: grid;
    place-items: center;
    transition: box-shadow 0.2s var(--ease);
}
.seed.on {
    box-shadow:
        0 0 0 3px var(--sc),
        0 0 0 5px var(--on-surface);
}
/* Theme set by the Launcher: the controls stay visible but can't be used */
.ext-off {
    opacity: 0.38;
}
.ext-note {
    margin: 0 0 12px;
    padding: 10px 14px;
    border-radius: 12px;
    background: var(--tc);
    color: var(--on-tc);
}
</style>
