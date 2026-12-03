<script setup lang="ts">
// Logo: an M3 Expressive cookie with the app's glyph, in the theme colors. The glyph is the app's own,
// given once at install (`mark` in kitConfig, the same glyph as the app icons from
// tools/build-app-icons.mjs): a filled icon, or the app's drawing inside the cookie (`mark.draw`).
// The props are for one-off marks (another app's, PoGo Utils' colored ones).
import { computed } from 'vue';
import M3Shape from './M3Shape.vue';
import Icon, { type IconName } from './Icon.vue';
import { kitMark } from '../lib/kitConfig';

const props = withDefaults(
    defineProps<{
        size?: number;
        glyph?: IconName;
        /** The cookie's color */
        fill?: string;
        /** The glyph's color */
        ink?: string;
    }>(),
    { size: 48, glyph: undefined, fill: 'var(--pc)', ink: 'var(--on-pc)' }
);

const mark = kitMark();
const glyph = computed(() => props.glyph ?? mark.glyph ?? 'icon');
// A glyph passed here wins over the app's drawing
const draw = computed(() => (props.glyph ? undefined : mark.draw));
const glyphSize = computed(() => Math.round(props.size * (mark.scale ?? 0.5)));
</script>

<template>
    <!-- Its class is its own (`app-mark`, not `mark`): a parent's scoped `.mark` (a badge on a tile)
         reaches a child component's root, and once took the mark out of an empty card -->
    <span class="app-mark" :style="{ width: `${size}px`, height: `${size}px`, color: ink }">
        <M3Shape kind="cookie" :size="size" :fill="fill">
            <component :is="draw" v-if="draw" />
        </M3Shape>
        <Icon
            v-if="!draw"
            :name="glyph"
            :size="glyphSize"
            filled
            :style="mark.rotate ? { rotate: `${mark.rotate}deg` } : undefined"
        />
    </span>
</template>

<style scoped>
.app-mark {
    position: relative;
    display: inline-grid;
    place-items: center;
    flex: none;
}
.app-mark > * {
    grid-area: 1 / 1;
}
</style>
