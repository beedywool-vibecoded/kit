<script setup lang="ts">
// Albums as a wall of covers (CoverCard): the newest large, the others in columns. The page puts its
// cards (or their skeletons) in the slot.
</script>

<template>
    <div class="wall"><slot /></div>
</template>

<style scoped>
/* A wall of covers: the newest large across two columns, the others in columns, of three heights in
   turn, each taking the first free place (so they stay in order). Rows of 8 px with 8 px between them:
   a height is 16 px times the rows it takes, less the last gap. */
.wall {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(240px, calc(50% - 4px)), 1fr));
    grid-auto-rows: 8px;
    gap: 8px;
}
.wall > :deep(*) {
    grid-row: span 10;
}
.wall > :deep(:nth-child(5n + 2)),
.wall > :deep(:nth-child(5n + 5)) {
    grid-row: span 14;
}
.wall > :deep(:nth-child(5n + 4)) {
    grid-row: span 12;
}
.wall > :deep(:first-child) {
    grid-column: span 2;
    grid-row: span 19;
}
@media (max-width: 760px) {
    .wall {
        margin-inline: -4px;
    }
}
</style>
