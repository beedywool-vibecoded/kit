<script setup lang="ts">
// A card of stat tiles. Same anatomy on every tile (label, value, one hint line): heights match
// without stretching. `tiles: null` while they load: the kit's load timing (LoadSwap), on a card of
// `skeleton` tiles (4) built like the real ones, so nothing below moves when they come.
import Icon, { type IconName } from './Icon.vue';
import LoadSwap from './LoadSwap.vue';
import SkeletonBlock from './SkeletonBlock.vue';

export interface Tile {
    icon: IconName;
    label: string;
    value: string;
    hint: string;
    hero?: boolean;
}
/** cols: a fixed number of columns (4 tiles as 2 × 2, so no row is left with a hole) */
withDefaults(defineProps<{ title: string; icon: IconName; tiles: Tile[] | null; cols?: number; skeleton?: number }>(), {
    cols: undefined,
    skeleton: 4,
});
</script>

<template>
    <LoadSwap :ready="!!tiles">
        <template #skeleton>
            <section class="card">
                <div class="card-head">
                    <Icon :name="icon" />
                    <h2>{{ title }}</h2>
                </div>
                <SkeletonBlock kind="custom" class="tiles-sk">
                    <dl
                        class="tiles-grid"
                        :class="{ fixed: cols }"
                        :style="cols ? { '--cols': cols } : undefined"
                        aria-hidden="true"
                    >
                        <!-- The real tile's lines, their text hidden under bars: the same height -->
                        <div v-for="i in skeleton" :key="i" class="tile">
                            <dt><span class="sk-bar ghost" style="width: 60%">&nbsp;</span></dt>
                            <dd>
                                <span class="v"><span class="sk-bar ghost" style="width: 50%">&nbsp;</span></span>
                                <span class="muted small hint"
                                    ><span class="sk-bar ghost sk-thin" style="width: 70%">&nbsp;</span></span
                                >
                            </dd>
                        </div>
                    </dl>
                </SkeletonBlock>
            </section>
        </template>
        <section class="card">
            <div class="card-head">
                <Icon :name="icon" />
                <h2>{{ title }}</h2>
            </div>
            <dl class="tiles-grid" :class="{ fixed: cols }" :style="cols ? { '--cols': cols } : undefined">
                <div v-for="t in tiles ?? []" :key="t.label" class="tile" :class="{ hero: t.hero }">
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
    </LoadSwap>
</template>

<style scoped>
/* The skeleton: no padding of its own; each bar sits in a line box of the real text's height (the
   icon's 18 px row for the label) */
.sk.tiles-sk {
    padding: 0;
}
.tiles-sk .tile .sk-bar.ghost {
    display: inline-block;
    height: 0.8em;
    vertical-align: middle;
    color: transparent;
}
.tiles-sk dt {
    min-height: 18px;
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
