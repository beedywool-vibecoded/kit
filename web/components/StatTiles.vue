<script setup lang="ts">
// A card of stat tiles. Same anatomy on every tile (label, value, one hint line): heights match
// without stretching.
import Icon, { type IconName } from './Icon.vue';
import ShapeLoader from './ShapeLoader.vue';

export interface Tile {
    icon: IconName;
    label: string;
    value: string;
    hint: string;
    hero?: boolean;
}
/** cols: a fixed number of columns (4 tiles as 2 × 2, so no row is left with a hole) */
defineProps<{ title: string; icon: IconName; tiles: Tile[] | null; cols?: number }>();
</script>

<template>
    <section class="card">
        <div class="card-head">
            <Icon :name="icon" />
            <h2>{{ title }}</h2>
        </div>
        <div v-if="!tiles" class="loading"><ShapeLoader small /></div>
        <dl v-else class="tiles-grid" :class="{ fixed: cols }" :style="cols ? { '--cols': cols } : undefined">
            <div v-for="t in tiles" :key="t.label" class="tile" :class="{ hero: t.hero }">
                <dt>
                    <Icon :name="t.icon" :size="18" /><span class="ellipsis">{{ t.label }}</span>
                </dt>
                <dd>
                    <span class="v">{{ t.value }}</span>
                    <span class="muted small hint">{{ t.hint }}</span>
                </dd>
            </div>
        </dl>
    </section>
</template>

<style scoped>
.loading {
    display: grid;
    place-items: center;
    min-height: 120px;
}
.tiles-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
    gap: 8px;
    align-items: start;
    margin: 0;
}
.tile {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
    padding: 14px 16px;
    border-radius: 16px;
    background: var(--sch);
}
.tile.hero {
    background: var(--pc);
    color: var(--on-pc);
}
.tile.hero dt,
.tile.hero .hint {
    color: inherit;
    opacity: 0.85;
}
dt {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    font-size: 13px;
    font-weight: 500;
    color: var(--on-sv);
}
dd {
    margin: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
}
.v {
    font-size: 24px;
    font-weight: 600;
    line-height: 1.15;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}
.hint {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
@media (max-width: 760px) {
    .tiles-grid {
        grid-template-columns: 1fr 1fr;
    }
}
.tiles-grid.fixed {
    grid-template-columns: repeat(var(--cols), minmax(0, 1fr));
}
</style>
