<script setup lang="ts">
// MediaEditor's Markup, like Google Photos: the bottom row picks what to add (Pen, Highlighter, Text,
// Stickers, Censor), the row above it holds that one's choices: a line's width and colour, the caption
// styles (a tap adds that text), the app's stickers (lib/editorStickers.ts; no set: no Stickers), the
// censors (blur, pixelate, black bar, shape, stamp, and the blur brush). A new element lands in the
// middle of what shows, chosen; its own options then replace this panel (EditorElementProps) and its
// actions float by it (EditorStage). With a sticker chosen, picking another swaps it.
import { computed } from 'vue';
import Icon, { type IconName } from './Icon.vue';
import SwatchRow from './EditorSwatchRow.vue';
import { useSession, type Markup } from '../lib/editorSession';
import { allStickers } from '../lib/editorStickers';
import { cropOf } from '../lib/editorGeometry';
import { makeElement, nextId, update, type CaptionStyle, type El, type NewKind, type Pt } from '../lib/editorModel';
import { kt } from '../lib/kitText';

const props = defineProps<{ centre: () => Pt }>();
const emit = defineEmits<{ added: [kind: El['kind']] }>();
const s = useSession();

const hasStickers = computed(() => allStickers(s.stickers).length > 0);
const MODES = computed<{ id: Markup; label: string; icon: IconName }[]>(() => [
    { id: 'pen', label: kt('edPen'), icon: 'pen' },
    { id: 'marker', label: kt('edHighlighter'), icon: 'highlighter' },
    { id: 'text', label: kt('edText'), icon: 'textFields' },
    ...(hasStickers.value ? [{ id: 'stickers' as const, label: kt('edStickers'), icon: 'addReaction' as const }] : []),
    { id: 'censor', label: kt('edCensor'), icon: 'censor' },
]);
function pickMode(m: Markup) {
    s.markup = m;
    s.selectedId = null;
    s.painting = m === 'pen' || m === 'marker' ? m : null;
}

function add(kind: NewKind, style?: CaptionStyle) {
    // Sizes and wide styles (a bar, a panel) follow the picture as cropped, placed in frame pixels
    const crop = cropOf(s.src, s.state.geometry);
    const c = props.centre();
    const e = makeElement(
        kind,
        nextId(s.state.els),
        { w: crop.w, h: crop.h },
        { x: c.x - crop.x, y: c.y - crop.y },
        s.prefs,
        style,
        { stamp: kt('edStampWords'), caption: kt('edYourText') }
    );
    e.x += crop.x;
    e.y += crop.y;
    if (style) s.prefs.captionStyle = style;
    s.state.els = [...s.state.els, e];
    s.selectedId = e.id;
    s.painting = null;
    s.commit();
    emit('added', kind);
}
function sticker(id: string) {
    s.prefs.sticker = id;
    const sel = s.selected;
    if (sel?.kind === 'sticker') {
        s.state.els = update(s.state.els, sel.id, { sticker: id } as Partial<El>);
        s.commit();
        return;
    }
    add('sticker');
}

const STYLES = computed<{ id: CaptionStyle; label: string; icon: IconName }[]>(() => [
    { id: 'classic', label: kt('edClassic'), icon: 'title' },
    { id: 'bar', label: kt('edBottomBar'), icon: 'subtitles' },
    { id: 'top', label: kt('edTopPanel'), icon: 'topPanel' },
    { id: 'plain', label: kt('edPlain'), icon: 'textFields' },
]);
const CENSORS = computed<{ id: NewKind | 'brush'; label: string; icon: IconName }[]>(() => [
    { id: 'blur', label: kt('edBlur'), icon: 'blur' },
    { id: 'pixelate', label: kt('edPixelate'), icon: 'pixelate' },
    { id: 'bar', label: kt('edBlackBar'), icon: 'rectangle' },
    { id: 'shape', label: kt('edShape'), icon: 'shapes' },
    { id: 'stamp', label: kt('edStamp'), icon: 'stamp' },
    { id: 'brush', label: kt('edBlurBrush'), icon: 'artist' },
]);
function censor(id: NewKind | 'brush') {
    if (id !== 'brush') return add(id);
    s.painting = s.painting === 'brush' ? null : 'brush';
    s.selectedId = null;
}

// Three widths for each line, as shares of the picture's shorter side (kept for the next time)
type ShareKey = 'penShare' | 'markerShare' | 'brushShare';
const WIDTHS: Record<ShareKey, [number, number, number]> = {
    penShare: [0.004, 0.008, 0.016],
    markerShare: [0.015, 0.025, 0.045],
    brushShare: [0.02, 0.04, 0.07],
};
const WIDTH_NAMES = computed(() => [kt('edThin'), kt('edMedium'), kt('edThick')]);
const shareKey = computed<ShareKey>(() =>
    s.markup === 'marker' ? 'markerShare' : s.markup === 'censor' ? 'brushShare' : 'penShare'
);
/** The width shown as chosen: the nearest of the three */
const widthIndex = computed(() => {
    const v = s.prefs[shareKey.value];
    const w = WIDTHS[shareKey.value];
    let best = 0;
    w.forEach((x, i) => Math.abs(x - v) < Math.abs(w[best]! - v) && (best = i));
    return best;
});
const colorKey = computed(() => (s.markup === 'marker' ? 'markerColor' : 'penColor'));
</script>

<template>
    <div class="ed-panel">
        <Transition name="row" mode="out-in">
            <div
                v-if="s.markup === 'pen' || s.markup === 'marker' || (s.markup === 'censor' && s.painting === 'brush')"
                :key="s.markup === 'censor' ? 'brush' : 'line'"
                class="ed-row"
                data-hscroll
            >
                <div class="ed-group" role="radiogroup" :aria-label="kt('edWidth')">
                    <button
                        v-for="(w, i) in WIDTHS[shareKey]"
                        :key="i"
                        v-tip="WIDTH_NAMES[i]"
                        type="button"
                        role="radio"
                        class="ed-round st"
                        :class="{ on: widthIndex === i }"
                        :aria-checked="widthIndex === i"
                        :aria-label="WIDTH_NAMES[i]"
                        @click="s.prefs[shareKey] = w"
                    >
                        <span class="dot" :style="{ width: `${6 + i * 5}px`, height: `${6 + i * 5}px` }" />
                    </button>
                </div>
                <template v-if="s.markup !== 'censor'">
                    <span class="ed-divider" aria-hidden="true" />
                    <SwatchRow v-model="s.prefs[colorKey]" />
                </template>
                <template v-else>
                    <span class="ed-divider" aria-hidden="true" />
                    <button type="button" class="ed-chip st on" @click="censor('brush')">
                        <Icon name="artist" :size="18" filled /> {{ kt('edBlurBrush') }}
                    </button>
                </template>
            </div>
            <div
                v-else-if="s.markup === 'text'"
                key="text"
                class="ed-row"
                role="group"
                :aria-label="kt('edAddText')"
                data-hscroll
            >
                <button v-for="t in STYLES" :key="t.id" type="button" class="ed-chip st" @click="add('caption', t.id)">
                    <Icon :name="t.icon" :size="18" /> {{ t.label }}
                </button>
            </div>
            <div v-else-if="s.markup === 'stickers'" key="stickers" class="ed-row" data-hscroll>
                <template v-for="(g, gi) in s.stickers?.groups ?? []" :key="gi">
                    <span v-if="gi" class="ed-divider" aria-hidden="true" />
                    <div class="ed-group ed-grid" role="group" :aria-label="g.label || kt('edAddSticker')">
                        <button
                            v-for="st in g.stickers"
                            :key="st.id"
                            v-tip="st.label"
                            type="button"
                            :class="s.stickers?.art ? 'sticker st' : 'ed-round st'"
                            :aria-label="st.label"
                            @click="sticker(st.id)"
                        >
                            <component :is="s.stickers.art.component" v-if="s.stickers?.art" :id="st.id" />
                            <Icon v-else :symbol="st.glyph ?? st.id" filled />
                        </button>
                    </div>
                </template>
            </div>
            <div v-else key="censor" class="ed-row" role="group" :aria-label="kt('edAddCensor')" data-hscroll>
                <button v-for="c in CENSORS" :key="c.id" type="button" class="ed-chip st" @click="censor(c.id)">
                    <Icon :name="c.icon" :size="18" /> {{ c.label }}
                </button>
            </div>
        </Transition>

        <div class="ed-row modes ed-first" role="radiogroup" :aria-label="kt('edMarkup')" data-hscroll>
            <button
                v-for="m in MODES"
                :key="m.id"
                type="button"
                role="radio"
                class="ed-opt st"
                :class="{ on: s.markup === m.id }"
                :aria-checked="s.markup === m.id"
                @click="pickMode(m.id)"
            >
                <span class="ed-ico"><Icon :name="m.icon" :filled="s.markup === m.id" /></span>
                <span>{{ m.label }}</span>
            </button>
        </div>
    </div>
</template>

<style scoped>
.modes {
    gap: 4px;
}
.dot {
    display: block;
    border-radius: 50%;
    background: currentColor;
}
/* An app's art stickers (Frames' journal set): the drawing itself, no round button */
.sticker {
    flex: none;
    display: grid;
    place-items: center;
    width: 48px;
    height: 48px;
    padding: 4px;
    border: none;
    border-radius: 12px;
    background: transparent;
    cursor: pointer;
}
.sticker > :deep(*) {
    width: 40px;
}
.row-enter-active {
    transition:
        opacity 0.2s var(--ease-decel),
        translate 0.24s var(--ease-decel);
}
.row-leave-active {
    transition: opacity 0.1s var(--ease);
}
.row-enter-from {
    opacity: 0;
    translate: 0 4px;
}
.row-leave-to {
    opacity: 0;
}
</style>
