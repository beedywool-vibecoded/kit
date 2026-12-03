<script setup lang="ts">
// Material Symbols Rounded: each name is a ligature of the self-hosted font (subset built by
// tools/build-icons.sh from the kit's lib/icons.ts and the app's web/src/icons.ts). No icon is drawn
// in code; the registry's few SVG entries are brand marks the font doesn't have.
import { computed } from 'vue';
import { iconOf, type IconName } from '../lib/icons';

export type { IconName };

const props = withDefaults(
    defineProps<{
        name?: IconName;
        /** A raw ligature, for icons chosen as data (an icon picker): it must be in the font too */
        symbol?: string;
        size?: number;
        filled?: boolean;
    }>(),
    { name: undefined, symbol: undefined, size: 22, filled: false }
);

const icon = computed(() => (props.symbol ? props.symbol : props.name ? iconOf(props.name) : undefined));
const svg = computed(() => (typeof icon.value === 'object' ? icon.value : null));
</script>

<template>
    <svg
        v-if="svg"
        class="ms-svg"
        :width="size"
        :height="size"
        :viewBox="svg.viewBox ?? '0 0 24 24'"
        fill="currentColor"
        aria-hidden="true"
    >
        <path :d="svg.path" />
    </svg>
    <span
        v-else
        class="ms"
        :class="{ filled }"
        :style="{ fontSize: `${size}px`, width: `${size}px`, height: `${size}px` }"
        aria-hidden="true"
        >{{ icon }}</span
    >
</template>

<style scoped>
.ms {
    font-family: 'Material Symbols Rounded';
    font-weight: normal;
    font-style: normal;
    line-height: 1;
    display: inline-grid;
    place-items: center;
    overflow: hidden;
    flex-shrink: 0;
    letter-spacing: normal;
    text-transform: none;
    white-space: nowrap;
    word-wrap: normal;
    direction: ltr;
    font-feature-settings: 'liga';
    -webkit-font-smoothing: antialiased;
    user-select: none;
}
.ms.filled {
    font-variation-settings: 'FILL' 1;
}
.ms-svg {
    flex-shrink: 0;
}
</style>
