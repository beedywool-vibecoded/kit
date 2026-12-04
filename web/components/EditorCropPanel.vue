<script setup lang="ts">
// Crop's options, like Google Photos: the straighten dial right under the picture, then one row with
// the quarter turn, the flips, Reset and the crop's shapes. The crop itself is dragged on the picture
// (EditorStage: corner brackets, edge bars, the thirds while dragging).
import { computed } from 'vue';
import Icon from './Icon.vue';
import EditorDial from './EditorDial.vue';
import { useSession } from '../lib/editorSession';
import {
    fitRatio,
    frameSize,
    isPlainGeometry,
    NO_GEOMETRY,
    RATIOS,
    ratioValue,
    type Ratio,
} from '../lib/editorGeometry';
import { kt } from '../lib/kitText';

const s = useSession();

function pickRatio(r: Ratio) {
    s.ratioId = r.id;
    const frame = frameSize(s.src, s.state.geometry.rot90);
    const v = ratioValue(r, frame);
    if (v === null) return;
    s.state.geometry = { ...s.state.geometry, crop: fitRatio(frame, v, s.state.geometry.crop ?? undefined) };
    s.commit();
}
const plain = computed(() => isPlainGeometry(s.src, s.state.geometry));
function reset() {
    s.ratioId = 'free';
    s.setGeometry({ ...NO_GEOMETRY });
}
/** The ratios' names (kitText); 4:3 and the like are the same in every language */
const ratioWord = (r: Ratio) =>
    r.id === 'free'
        ? kt('edRatioFree')
        : r.id === 'original'
          ? kt('edRatioOriginal')
          : r.id === '1:1'
            ? kt('edRatioSquare')
            : r.label;
const deg = (v: number) => `${v > 0 ? '+' : ''}${Math.round(v * 10) / 10}°`;
</script>

<template>
    <div class="ed-panel">
        <EditorDial
            :model-value="s.state.geometry.angle"
            :min="-45"
            :max="45"
            :step="0.5"
            :tick="1"
            :label="kt('edStraighten')"
            :format="deg"
            @update:model-value="s.setAngle($event)"
            @change="s.commit()"
            @hold="s.scrubbing = $event"
        />
        <div class="ed-row" data-hscroll>
            <button
                v-tip="kt('edTurnLeft')"
                type="button"
                class="ed-ib st"
                :aria-label="kt('edTurnLeft')"
                @click="s.turn(-1)"
            >
                <Icon name="rotateLeft" />
            </button>
            <button
                v-tip="kt('edFlipSideways')"
                type="button"
                class="ed-ib st"
                :aria-label="kt('edFlipSideways')"
                @click="s.flip('h')"
            >
                <Icon name="flip" />
            </button>
            <button
                v-tip="kt('edFlipUpsideDown')"
                type="button"
                class="ed-ib st"
                :aria-label="kt('edFlipUpsideDown')"
                @click="s.flip('v')"
            >
                <Icon name="flip" class="turned" />
            </button>
            <button
                v-tip="kt('edResetCrop')"
                type="button"
                class="ed-ib st"
                :aria-label="kt('edResetCrop')"
                :disabled="plain && s.ratioId === 'free'"
                @click="reset"
            >
                <Icon name="reset" />
            </button>
            <span class="ed-divider" aria-hidden="true" />
            <div class="ed-group" role="radiogroup" :aria-label="kt('edShape')">
                <button
                    v-for="r in RATIOS"
                    :key="r.id"
                    type="button"
                    role="radio"
                    class="ed-chip st"
                    :class="{ on: s.ratioId === r.id }"
                    :aria-checked="s.ratioId === r.id"
                    @click="pickRatio(r)"
                >
                    {{ ratioWord(r) }}
                </button>
            </div>
        </div>
    </div>
</template>

<style scoped>
.turned {
    rotate: 90deg;
}
</style>
