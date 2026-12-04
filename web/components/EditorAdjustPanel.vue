<script setup lang="ts">
// Adjust, like Google Photos: the chosen setting's name and value over the ruler dial, and a row of
// round buttons, one per setting (a ring in the accent on the changed ones), Reset all first. A double
// tap on the dial, or its reset button, puts that one back to 0.
import { computed } from 'vue';
import Icon, { type IconName } from './Icon.vue';
import EditorDial from './EditorDial.vue';
import { useSession } from '../lib/editorSession';
import { ADJUST_KEYS, NO_ADJUST, type Adjust } from '../lib/editorColor';
import { kt } from '../lib/kitText';

const s = useSession();
const SETTINGS: Record<keyof Adjust, { label: () => string; icon: IconName }> = {
    exposure: { label: () => kt('edExposure'), icon: 'exposure' },
    brightness: { label: () => kt('edBrightness'), icon: 'brightness' },
    contrast: { label: () => kt('edContrast'), icon: 'contrast' },
    highlights: { label: () => kt('edHighlights'), icon: 'highlights' },
    shadows: { label: () => kt('edShadows'), icon: 'shadows' },
    saturation: { label: () => kt('edSaturation'), icon: 'saturation' },
    warmth: { label: () => kt('edWarmth'), icon: 'warmth' },
};
const value = computed(() => s.state.look.adjust[s.adjustKey]);
function set(v: number) {
    s.setLook({ ...s.state.look, adjust: { ...s.state.look.adjust, [s.adjustKey]: v } }, false);
}
const any = computed(() => ADJUST_KEYS.some((k) => s.state.look.adjust[k]));
const resetAll = () => s.setLook({ ...s.state.look, adjust: { ...NO_ADJUST } });
const signed = (v: number) => (v > 0 ? `+${Math.round(v)}` : String(Math.round(v)));
</script>

<template>
    <div class="ed-panel">
        <EditorDial
            :model-value="value"
            :min="-100"
            :max="100"
            :label="SETTINGS[s.adjustKey].label()"
            :format="signed"
            @update:model-value="set"
            @change="s.commit()"
        />
        <div class="ed-row ed-grid" role="radiogroup" :aria-label="kt('edSetting')" data-hscroll>
            <button
                v-tip="kt('edResetAll')"
                type="button"
                class="ed-ib st"
                :aria-label="kt('edResetAll')"
                :disabled="!any"
                @click="resetAll"
            >
                <Icon name="reset" />
            </button>
            <span class="ed-divider" aria-hidden="true" />
            <button
                v-for="k in ADJUST_KEYS"
                :key="k"
                v-tip="SETTINGS[k].label()"
                type="button"
                role="radio"
                class="ed-round st"
                :class="{ on: s.adjustKey === k, changed: !!s.state.look.adjust[k] }"
                :aria-checked="s.adjustKey === k"
                :aria-label="s.state.look.adjust[k] ? kt('edChanged', SETTINGS[k].label()) : SETTINGS[k].label()"
                @click="s.adjustKey = k"
            >
                <Icon :name="SETTINGS[k].icon" :filled="s.adjustKey === k" />
            </button>
        </div>
    </div>
</template>
