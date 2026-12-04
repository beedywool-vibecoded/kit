<script setup lang="ts">
// The colours a text, a shape or a line can take (Stash's swatches): white and black, the picture's
// own ink, and the theme's roles, resolved when drawn. 36 px swatches with 48 px of row around them.
import Icon from './Icon.vue';
import { colorOf } from '../lib/editorRender';
import type { ColorKey } from '../lib/editorModel';
import { kt } from '../lib/kitText';

const model = defineModel<ColorKey>({ required: true });
const COLORS: { id: ColorKey; label: () => string }[] = [
    { id: 'white', label: () => kt('edWhite') },
    { id: 'black', label: () => kt('edBlack') },
    { id: 'primary', label: () => kt('edPrimary') },
    { id: 'pc', label: () => kt('edPrimaryContainer') },
    { id: 'secondary', label: () => kt('edSecondary') },
    { id: 'tertiary', label: () => kt('edTertiary') },
    { id: 'tc', label: () => kt('edTertiaryContainer') },
    { id: 'error', label: () => kt('edRed') },
];
</script>

<template>
    <div class="swatches" role="radiogroup" :aria-label="kt('edColour')">
        <button
            v-for="c in COLORS"
            :key="c.id"
            v-tip="c.label()"
            type="button"
            role="radio"
            class="sw st"
            :class="{ on: model === c.id }"
            :aria-checked="model === c.id"
            :aria-label="c.label()"
            :style="{ '--sw': colorOf(c.id) }"
            @click="model = c.id"
        >
            <Icon v-if="model === c.id" name="check" :size="18" />
        </button>
    </div>
</template>

<style scoped>
/* Inside an .ed-row: one line that scrolls with it on a phone, wrapped in the side column */
.swatches {
    flex: none;
    display: flex;
    align-items: center;
    gap: 8px;
}
:global(.editor.side) .swatches {
    flex-wrap: wrap;
    justify-content: center;
}
.sw {
    display: grid;
    place-items: center;
    width: 36px;
    height: 36px;
    margin: 6px 0;
    padding: 0;
    border: 1px solid var(--outline-v);
    border-radius: 50%;
    background: var(--sw);
    cursor: pointer;
    transition: border-radius 0.2s var(--ease);
}
.sw.on {
    border-radius: 12px;
    outline: 2px solid var(--primary);
    outline-offset: 2px;
}
.sw :deep(.ms) {
    color: var(--sw);
    filter: invert(1) grayscale(1) contrast(9);
}
</style>
