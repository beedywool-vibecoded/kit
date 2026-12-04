<script setup lang="ts">
// The chosen element's own options, in place of Markup's panel (its actions float by it: EditorStage):
// a text's words, style, alignment and colour (its size: the corner handle or two fingers); a blur's
// shape and strength; a line's width and colour; a shape's form and colour; a stamp's words. What is
// set becomes the next one's style. Glyph stickers: the glyph, the shape behind it (or none) and its
// colour (an app's art stickers keep Markup's sticker row instead: MediaEditor).
import { computed, nextTick, onMounted, ref } from 'vue';
import Icon, { type IconName } from './Icon.vue';
import M3Shape from './M3Shape.vue';
import EditorDial from './EditorDial.vue';
import SwatchRow from './EditorSwatchRow.vue';
import { allStickers } from '../lib/editorStickers';
import { kt } from '../lib/kitText';
import { useSession } from '../lib/editorSession';
import {
    clamp,
    update,
    type Align,
    type CaptionStyle,
    type ColorKey,
    type El,
    type ShapeName,
} from '../lib/editorModel';

const s = useSession();
const textBox = ref<HTMLTextAreaElement>();
const sel = computed(() => s.selected);
const short = computed(() => Math.min(s.src.w, s.src.h));

function setSel(patch: Record<string, unknown>, step = true) {
    const e = sel.value;
    if (!e) return;
    s.state.els = update(s.state.els, e.id, patch as Partial<El>);
    if (step) s.commit();
}

const CAPTION_STYLES = computed<{ id: CaptionStyle; short: string }[]>(() => [
    { id: 'classic', short: kt('edClassic') },
    { id: 'bar', short: kt('edBar') },
    { id: 'top', short: kt('edPanel') },
    { id: 'plain', short: kt('edPlain') },
]);
const ALIGNS: { id: Align; label: () => string; icon: IconName }[] = [
    { id: 'left', label: () => kt('edAlignLeft'), icon: 'alignLeft' },
    { id: 'center', label: () => kt('edAlignCentre'), icon: 'alignCenter' },
    { id: 'right', label: () => kt('edAlignRight'), icon: 'alignRight' },
];
const SHAPES = computed<{ id: ShapeName; label: string }[]>(() => [
    { id: 'rect', label: kt('edRectangle') },
    { id: 'ellipse', label: kt('edOval') },
    { id: 'cookie', label: kt('edCookie') },
    { id: 'sunny', label: kt('edSunny') },
    { id: 'flower', label: kt('edFlower') },
    { id: 'clover', label: kt('edClover') },
    { id: 'burst', label: kt('edBurst') },
]);
// Glyph stickers: the shape behind the glyph, or nothing
const BACKDROPS = computed<{ id: ShapeName | 'none'; label: string }[]>(() => [
    { id: 'none', label: kt('edNothingBehind') },
    ...SHAPES.value,
]);
const stickerList = computed(() => allStickers(s.stickers));
function setBackdrop(b: ShapeName | 'none') {
    setSel({ backdrop: b });
    s.prefs.backdrop = b;
}
// One button for the alignment: a tap moves to the next (left, centre, right), like Google Photos
const alignOf = (a: Align) => ALIGNS.find((x) => x.id === a) ?? ALIGNS[1]!;
function nextAlign(a: Align) {
    const i = ALIGNS.findIndex((x) => x.id === a);
    const next = ALIGNS[(i + 1) % ALIGNS.length]!.id;
    setSel({ align: next });
    s.prefs.align = next;
}
function setColor(c: ColorKey) {
    const e = sel.value;
    if (!e) return;
    setSel({ color: c });
    if (e.kind === 'caption') s.prefs.captionColor = c;
    if (e.kind === 'shape') s.prefs.shapeColor = c;
    if (e.kind === 'sticker') s.prefs.stickerColor = c;
    if (e.kind === 'pen') s.prefs[e.marker ? 'markerColor' : 'penColor'] = c;
}
function setCaptionStyle(st: CaptionStyle) {
    const e = sel.value;
    if (e?.kind !== 'caption') return;
    s.prefs.captionStyle = st;
    const color =
        st === 'top' && e.color === 'white' ? 'black' : st !== 'top' && e.color === 'black' ? 'white' : e.color;
    setSel({ style: st, color });
}
const blurMax = computed(() => Math.max(10, Math.round(short.value * 0.08)));
const blockMax = computed(() => Math.max(10, Math.round(short.value * 0.12)));
const brushMax = computed(() => Math.max(20, Math.round(short.value * 0.2)));
const px = (v: number) => `${Math.round(v)} px`;
/** Dial values: picture pixels; the share is kept for the next element */
function slide(key: 'strength' | 'block' | 'radius', v: number) {
    setSel({ [key]: v }, false);
    const e = sel.value;
    const k = e?.kind;
    if (key === 'strength') s.prefs.blurShare = clamp(v / short.value, 0.001, 0.2);
    if (key === 'block') s.prefs.blockShare = clamp(v / short.value, 0.001, 0.2);
    if (key === 'radius' && k === 'brush') s.prefs.brushShare = clamp(v / short.value, 0.002, 0.3);
    if (key === 'radius' && e?.kind === 'pen')
        s.prefs[e.marker ? 'markerShare' : 'penShare'] = clamp(v / short.value, 0.001, 0.1);
}
function focusText() {
    void nextTick(() => {
        textBox.value?.focus({ preventScroll: true });
        textBox.value?.setSelectionRange(0, textBox.value.value.length);
    });
}
// A text just added (its sample words): ready to type over them
onMounted(() => {
    if (sel.value?.kind === 'caption' && sel.value.text === kt('edYourText')) focusText();
});
defineExpose({ focusText });
</script>

<template>
    <section v-if="sel" class="ed-panel props">
        <template v-if="sel.kind === 'caption'">
            <label class="tf"
                ><span class="lbl">{{ kt('edText') }}</span
                ><textarea
                    ref="textBox"
                    rows="1"
                    :value="sel.text"
                    maxlength="400"
                    @input="setSel({ text: ($event.target as HTMLTextAreaElement).value }, false)"
                    @change="s.commit()"
                />
            </label>
            <div class="ed-row" data-hscroll>
                <div class="ed-group" role="radiogroup" :aria-label="kt('edStyle')">
                    <button
                        v-for="c in CAPTION_STYLES"
                        :key="c.id"
                        type="button"
                        role="radio"
                        class="ed-chip st"
                        :class="{ on: sel.style === c.id }"
                        :aria-checked="sel.style === c.id"
                        @click="setCaptionStyle(c.id)"
                    >
                        {{ c.short }}
                    </button>
                </div>
                <span class="ed-divider" aria-hidden="true" />
                <button
                    v-tip="kt('edAlignment', alignOf(sel.align).label())"
                    type="button"
                    class="ed-round st"
                    :aria-label="kt('edAlignment', alignOf(sel.align).label())"
                    @click="nextAlign(sel.align)"
                >
                    <Icon :name="alignOf(sel.align).icon" />
                </button>
            </div>
        </template>

        <label v-if="sel.kind === 'stamp'" class="tf"
            ><span class="lbl">{{ kt('edText') }}</span
            ><input
                :value="sel.text"
                maxlength="40"
                @input="setSel({ text: ($event.target as HTMLInputElement).value }, false)"
                @change="s.commit()"
            />
        </label>

        <template v-if="sel.kind === 'blur' || sel.kind === 'pixelate'">
            <EditorDial
                v-if="sel.kind === 'blur'"
                :model-value="sel.strength"
                :min="1"
                :max="blurMax"
                :label="kt('edStrength')"
                :format="px"
                :resettable="false"
                @update:model-value="slide('strength', $event)"
                @change="s.commit()"
            />
            <EditorDial
                v-else
                :model-value="sel.block"
                :min="2"
                :max="blockMax"
                :label="kt('edBlockSize')"
                :format="px"
                :resettable="false"
                @update:model-value="slide('block', $event)"
                @change="s.commit()"
            />
            <div class="ed-row" role="radiogroup" :aria-label="kt('edShape')" data-hscroll>
                <button
                    v-for="sh in SHAPES.slice(0, 2)"
                    :key="sh.id"
                    type="button"
                    role="radio"
                    class="ed-chip st"
                    :class="{ on: sel.shape === sh.id }"
                    :aria-checked="sel.shape === sh.id"
                    @click="setSel({ shape: sh.id })"
                >
                    <Icon :name="sh.id === 'rect' ? 'rectangle' : 'oval'" :size="18" :filled="sel.shape === sh.id" />
                    {{ sh.label }}
                </button>
            </div>
        </template>

        <template v-if="sel.kind === 'brush' || sel.kind === 'pen'">
            <EditorDial
                :model-value="sel.radius"
                :min="1"
                :max="brushMax"
                :label="sel.kind === 'pen' ? kt('edWidth') : kt('edBrushSize')"
                :format="px"
                :resettable="false"
                @update:model-value="slide('radius', $event)"
                @change="s.commit()"
            />
            <EditorDial
                v-if="sel.kind === 'brush'"
                :model-value="sel.strength"
                :min="1"
                :max="blurMax"
                :label="kt('edStrength')"
                :format="px"
                :resettable="false"
                @update:model-value="slide('strength', $event)"
                @change="s.commit()"
            />
        </template>

        <div v-if="sel.kind === 'shape'" class="ed-row" role="radiogroup" :aria-label="kt('edShape')" data-hscroll>
            <button
                v-for="sh in SHAPES"
                :key="sh.id"
                v-tip="sh.label"
                type="button"
                role="radio"
                class="ed-round st"
                :class="{ on: sel.shape === sh.id }"
                :aria-checked="sel.shape === sh.id"
                :aria-label="sh.label"
                @click="(setSel({ shape: sh.id }), (s.prefs.shape = sh.id))"
            >
                <span v-if="sh.id === 'rect'" class="mini rect" /><span
                    v-else-if="sh.id === 'ellipse'"
                    class="mini oval"
                /><M3Shape v-else :kind="sh.id" :size="22" />
            </button>
        </div>

        <template v-if="sel.kind === 'sticker'">
            <div class="ed-row ed-grid" role="radiogroup" :aria-label="kt('edSticker')" data-hscroll>
                <button
                    v-for="st in stickerList"
                    :key="st.id"
                    v-tip="st.label"
                    type="button"
                    role="radio"
                    class="ed-round st"
                    :class="{ on: sel.sticker === st.id }"
                    :aria-checked="sel.sticker === st.id"
                    :aria-label="st.label"
                    @click="(setSel({ sticker: st.id }), (s.prefs.sticker = st.id))"
                >
                    <Icon :symbol="st.glyph ?? st.id" :filled="sel.sticker === st.id" />
                </button>
            </div>
            <div class="ed-row" data-hscroll>
                <div class="ed-group ed-grid" role="radiogroup" :aria-label="kt('edBehindIt')">
                    <button
                        v-for="sh in BACKDROPS"
                        :key="sh.id"
                        v-tip="sh.label"
                        type="button"
                        role="radio"
                        class="ed-round st"
                        :class="{ on: sel.backdrop === sh.id }"
                        :aria-checked="sel.backdrop === sh.id"
                        :aria-label="sh.label"
                        @click="setBackdrop(sh.id)"
                    >
                        <Icon v-if="sh.id === 'none'" name="block" :size="20" /><span
                            v-else-if="sh.id === 'rect'"
                            class="mini rect"
                        /><span v-else-if="sh.id === 'ellipse'" class="mini oval" /><M3Shape
                            v-else
                            :kind="sh.id"
                            :size="22"
                        />
                    </button>
                </div>
                <span class="ed-divider" aria-hidden="true" />
                <SwatchRow :model-value="sel.color" @update:model-value="setColor" />
            </div>
        </template>

        <div v-else-if="'color' in sel" class="ed-row" data-hscroll>
            <SwatchRow :model-value="sel.color" @update:model-value="setColor" />
        </div>
    </section>
</template>

<style scoped>
.props .tf {
    flex: none;
    min-height: 56px;
    background: var(--sch);
}
.tf textarea,
.tf input {
    width: 100%;
    min-height: 1.4em;
    padding: 0;
    resize: none;
    border: none;
    background: transparent;
    color: var(--on-surface);
    font: inherit;
    font-size: 15px;
    outline: none;
    field-sizing: content;
    max-height: 4.2em;
}
.mini {
    display: block;
    width: 20px;
    height: 16px;
    background: currentColor;
    border-radius: 2px;
}
.mini.oval {
    height: 14px;
    border-radius: 50%;
}
</style>
