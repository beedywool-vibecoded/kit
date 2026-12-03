<script setup lang="ts">
// One collapsible section of a settings form: icon, title and a one-line summary of what is
// chosen; the whole row is the target (state layer), the fields open below it
import M3Expand from './M3Expand.vue';
import Icon, { type IconName } from './Icon.vue';

defineProps<{ icon: IconName; title: string; summary: string; open?: boolean }>();
</script>

<template>
    <M3Expand class="sect" :initially-open="open">
        <template #summary>
            <span class="ic"><Icon :name="icon" :size="20" /></span>
            <span class="txt">
                <span class="t">{{ title }}</span>
                <span class="muted small ellipsis">{{ summary }}</span>
            </span>
        </template>
        <div class="content"><slot /></div>
    </M3Expand>
</template>

<style scoped>
/* Fields inside a section: one tone above it, else they melt into it. --sect-row overrides that
   tone: an M3Dialog sets it (the section is already at --schh there, nothing is higher), and so
   can an app (Lock: a tint one step above --schh). */
.content :deep(.tf),
.content :deep(.field-btn) {
    background: var(--sect-row, var(--schh));
}
.sect {
    border-radius: 6px;
    background: var(--sch);
}
.sect:first-child {
    border-top-left-radius: 20px;
    border-top-right-radius: 20px;
}
.sect:last-child {
    border-bottom-left-radius: 20px;
    border-bottom-right-radius: 20px;
}
.sect :deep(> .head) {
    gap: 14px;
    min-height: 64px;
    padding: 10px 16px;
    border-radius: inherit;
    cursor: pointer;
}
.ic {
    display: grid;
    place-items: center;
    width: 36px;
    height: 36px;
    flex: none;
    border-radius: 12px;
    background: var(--secc);
    color: var(--on-secc);
}
.txt {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-width: 0;
}
.t {
    color: var(--on-surface);
    font-size: 15px;
    font-weight: 500;
}
.content :deep(.sw) {
    background: var(--sect-row, var(--schh));
}
.content {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 4px 16px 18px;
}
/* Phones: button groups fit the section instead of scrolling */
@media (max-width: 480px) {
    .content {
        padding: 4px 12px 16px;
    }
    .content :deep(.segmented > button) {
        padding: 0 10px;
    }
}
</style>
