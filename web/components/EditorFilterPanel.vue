<script setup lang="ts">
// Filters, like Google Photos: a row of live thumbnails of the picture itself (as cropped and adjusted,
// or the video's current frame), each with its filter and name, and the chosen one's strength on the
// dial above them (resting at 100 %).
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import EditorDial from './EditorDial.vue';
import { useSession } from '../lib/editorSession';
import { applyToPixels, FILTERS, pipelineOf, type FilterId } from '../lib/editorColor';
import { canvas, drawPicture } from '../lib/editorRender';
import { outputSize } from '../lib/editorGeometry';
import { kt, type KitTextKey } from '../lib/kitText';

const s = useSession();
/** A filter's name (kitText: `edFilterVivid`…) */
const filterWord = (id: FilterId) => kt(`edFilter${id.charAt(0).toUpperCase()}${id.slice(1)}` as KitTextKey);
const tiles = ref<HTMLCanvasElement[]>([]);
/** Pixels of each thumbnail (drawn at twice its 64 px for sharp screens) */
const SIDE = 128;

/**
 * The picture as edited, small, once per change of the photo's shape or its adjustments (not per
 * filter or strength), a centred square; each tile gets its filter on top. Drawn from the preview's
 * working copy (a few megapixels), never the original.
 */
let drawn = '';
let drawnFrom: unknown = null;
function draw() {
    const src = s.source;
    if (!src) return;
    const key = JSON.stringify([s.state.geometry, s.state.look.adjust]);
    // A video's thumbnails show its frame of the moment: drawn again whenever asked
    if (key === drawn && src === drawnFrom && !(src instanceof HTMLVideoElement)) return;
    drawn = key;
    drawnFrom = src;
    const out = outputSize(s.src, s.state.geometry);
    const k = SIDE / Math.min(out.w, out.h);
    const [, g] = canvas(SIDE, SIDE);
    const [big, bg] = canvas(out.w * k, out.h * k);
    drawPicture(
        bg,
        src,
        s.src,
        s.state.geometry,
        { adjust: { ...s.state.look.adjust }, filter: 'none', strength: 100 },
        k
    );
    g.drawImage(big, (SIDE - big.width) / 2, (SIDE - big.height) / 2);
    const base = g.getImageData(0, 0, SIDE, SIDE);
    FILTERS.forEach((f, i) => {
        const t = tiles.value[i];
        if (!t) return;
        const img = new ImageData(new Uint8ClampedArray(base.data), SIDE, SIDE);
        applyToPixels(img.data, pipelineOf({ adjust: { ...s.state.look.adjust }, filter: f.id, strength: 100 }));
        t.getContext('2d')!.putImageData(img, 0, 0);
    });
}
// Changes come in bursts (a crop dragged, an undo): drawn once they pause
let timer = 0;
function later() {
    clearTimeout(timer);
    timer = window.setTimeout(draw, 150);
}
onMounted(() => void nextTick(draw));
onBeforeUnmount(() => clearTimeout(timer));
watch(() => [s.source, s.state.geometry, s.state.look.adjust], later);

function pick(id: FilterId) {
    if (s.state.look.filter === id) return;
    s.setLook({ ...s.state.look, filter: id, strength: 100 });
}
const none = computed(() => s.state.look.filter === 'none');
const pct = (v: number) => `${Math.round(v)} %`;
</script>

<template>
    <div class="ed-panel">
        <EditorDial
            class="strength"
            :class="{ off: none }"
            :off="none"
            :model-value="s.state.look.strength"
            :min="0"
            :max="100"
            :tick="2"
            :label="none ? kt('edStrength') : filterWord(s.state.look.filter)"
            :format="pct"
            :resettable="false"
            :aria-disabled="none"
            @update:model-value="s.setLook({ ...s.state.look, strength: $event }, false)"
            @change="s.commit()"
        />
        <div class="ed-row ed-grid filters" role="radiogroup" :aria-label="kt('edFilter')" data-hscroll>
            <button
                v-for="f in FILTERS"
                :key="f.id"
                type="button"
                role="radio"
                class="filter st"
                :class="{ on: s.state.look.filter === f.id }"
                :aria-checked="s.state.look.filter === f.id"
                @click="pick(f.id)"
            >
                <canvas ref="tiles" :width="SIDE" :height="SIDE" aria-hidden="true" />
                <span>{{ filterWord(f.id) }}</span>
            </button>
        </div>
    </div>
</template>

<style scoped>
.filters {
    --cell: 64px;
    gap: 12px;
    align-items: flex-start;
    padding-top: 4px;
    padding-bottom: 2px;
}
/* The chosen ring is drawn outside the thumbnail: the state layer's clipping (.st) must not cut it */
.filter.st {
    overflow: visible;
}
/* Hover and press light up the thumbnail only, never the label under it */
.filter.st::after {
    inset: 0 0 auto;
    height: 64px;
    border-radius: 12px;
    transition:
        opacity 0.2s var(--ease),
        border-radius 0.2s var(--ease);
}
.filter.st.on::after {
    border-radius: 20px;
}
.filter {
    flex: none;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    width: 64px;
    padding: 0;
    border: none;
    border-radius: 14px;
    background: none;
    color: var(--on-sv);
    font: inherit;
    font-size: 12px;
    font-weight: 500;
    cursor: pointer;
}
.filter canvas {
    width: 64px;
    height: 64px;
    border-radius: 12px;
    background: var(--sch);
    outline: 2px solid transparent;
    outline-offset: 2px;
    transition:
        border-radius 0.2s var(--ease),
        outline-color 0.2s var(--ease);
}
.filter.on {
    color: var(--on-surface);
    font-weight: 600;
}
.filter.on canvas {
    border-radius: 20px;
    outline-color: var(--primary);
}
.strength {
    transition: opacity 0.2s var(--ease);
}
.strength.off {
    opacity: 0.38;
    pointer-events: none;
}
</style>
