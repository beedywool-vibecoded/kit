<script setup lang="ts">
// The M3 confirmation dialog (small, never full screen): "Delete this trip?", Cancel / Delete
import { computed } from 'vue';
import M3Dialog from './M3Dialog.vue';
import { answerConfirm, confirmState } from '../lib/confirm';

// Closed by Escape or the scrim: as Cancel
const open = computed({
    get: () => confirmState.open,
    set: (v: boolean) => !v && confirmState.open && answerConfirm(false),
});
</script>

<template>
    <M3Dialog v-model="open" :title="confirmState.title" no-close>
        <p class="txt">{{ confirmState.text }}</p>
        <template #actions>
            <span class="spacer" />
            <button type="button" class="btn btn-text st" @click="answerConfirm(false)">
                {{ confirmState.cancel }}
            </button>
            <button
                type="button"
                :class="['btn btn-filled st', { 'danger-b': confirmState.danger }]"
                @click="answerConfirm(true)"
            >
                {{ confirmState.action }}
            </button>
        </template>
    </M3Dialog>
</template>

<style scoped>
.txt {
    margin: 0;
    color: var(--on-sv);
}
.spacer {
    flex: 1;
}
.danger-b {
    background: var(--error);
    color: var(--on-error, #fff);
}
</style>
