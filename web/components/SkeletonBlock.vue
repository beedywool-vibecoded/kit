<script setup lang="ts">
// Placeholder while a card's data loads: rounded bars that shimmer, shaped like what comes
// (`rows`: list rows with a round icon; `lines`: text; `tiles`: a grid of stat tiles; `item`: a
// list card's 40 px tile, a 20 px title line and a 13 px details line, the exact height of the real
// one). Keeps the card at its final height so nothing jumps when the data arrives. Reduced motion: still.
// It fades in only after 300 ms (--sk-delay): a quick load goes straight from nothing to the content,
// without a flash of grey in between (Frames). Its height is there from the start all the same.
// Put it in LoadSwap's `skeleton` slot: LoadSwap adds the rest of the timing (shown at least 500 ms,
// a cross-fade to the content, never again on a refetch) and sets --sk-delay to 0 (it does the wait).
// A shape of the app's own (a photo grid, an album cover): `kind="custom"` and the bars in the
// default slot, each with the class `sk-bar` (`sk-thin` for a details line); the app lays them out.
import { kt } from '../lib/kitText';

withDefaults(defineProps<{ kind?: 'rows' | 'lines' | 'tiles' | 'item' | 'custom'; count?: number }>(), {
    kind: 'lines',
    count: 3,
});
</script>

<template>
    <div class="sk" :class="kind" aria-busy="true" :aria-label="kt('loading')">
        <slot v-if="kind === 'custom'" />
        <template v-else-if="kind === 'rows'">
            <div v-for="i in count" :key="i" class="row">
                <span class="bar dot" />
                <span class="col">
                    <span class="bar" :style="{ width: `${70 - ((i * 17) % 30)}%` }" />
                    <span class="bar thin" :style="{ width: `${45 - ((i * 11) % 20)}%` }" />
                </span>
            </div>
        </template>
        <template v-else-if="kind === 'item'">
            <div v-for="i in count" :key="i" class="row">
                <span class="bar square" />
                <span class="col item-col">
                    <span class="line title"><span class="bar" :style="{ width: `${62 - ((i * 17) % 24)}%` }" /></span>
                    <span class="line small"
                        ><span class="bar thin" :style="{ width: `${48 - ((i * 11) % 18)}%` }"
                    /></span>
                </span>
                <span class="trail" />
            </div>
        </template>
        <template v-else-if="kind === 'tiles'">
            <span v-for="i in count" :key="i" class="bar tile" />
        </template>
        <template v-else>
            <span
                v-for="i in count"
                :key="i"
                class="bar"
                :style="{ width: i === count ? '55%' : `${92 - ((i * 13) % 20)}%` }"
            />
        </template>
    </div>
</template>

<style scoped>
.sk {
    animation: sk-show 0.25s var(--ease) var(--sk-delay, 0.3s) both;
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 4px 0;
}
.sk.item {
    flex: 1;
    padding: 0;
}
/* Line boxes as tall as the text they stand for (20 px title, 13 px details, line-height 1.45) */
.item-col {
    gap: 2px;
}
.line {
    display: flex;
    align-items: center;
}
.line.title {
    height: calc(20px * 1.45);
}
.line.small {
    height: calc(13px * 1.45);
}
.line .bar {
    flex: none;
}
.bar.square {
    width: 40px;
    height: 40px;
    flex: none;
    border-radius: 12px;
}
.trail {
    flex: none;
    width: 40px;
    height: 40px;
}
.sk.tiles {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
    gap: 12px;
}
.row {
    display: flex;
    align-items: center;
    gap: 14px;
}
.col {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 8px;
}
.bar,
.sk :slotted(.sk-bar) {
    display: block;
    height: 14px;
    border-radius: 7px;
    background: linear-gradient(90deg, var(--schh) 0%, var(--sch) 40%, var(--schh) 80%) 0 0 / 200% 100%;
    animation: shimmer 1.4s linear infinite;
}
.bar.thin,
.sk :slotted(.sk-thin) {
    height: 10px;
}
.bar.dot {
    width: 40px;
    height: 40px;
    flex: none;
    border-radius: 20px;
}
.bar.tile {
    height: 96px;
    border-radius: 20px;
}
@keyframes shimmer {
    to {
        background-position: -200% 0;
    }
}
@keyframes sk-show {
    from {
        opacity: 0;
    }
}
@media (prefers-reduced-motion: reduce) {
    .bar,
    .sk :slotted(.sk-bar) {
        animation: none;
    }
    .sk {
        animation-duration: 0.01s;
    }
}
</style>
