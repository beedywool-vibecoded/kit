<script setup lang="ts">
// Settings → Appearance, in an app with media: the viewer's strip of small pictures on or off
// (lib/viewerStrip.ts). One `.setting` row of the card, with a switch.
import M3Switch from './M3Switch.vue';
import { viewerStrip } from '../lib/viewerStrip';
import { kt } from '../lib/kitText';
</script>

<template>
    <div class="setting strip-row">
        <div class="grow">
            <div>{{ kt('vsTitle') }}</div>
            <div class="muted small">{{ kt('vsHint') }}</div>
        </div>
        <M3Switch v-model="viewerStrip" :label="kt('vsTitle')" />
    </div>
</template>

<style scoped>
.strip-row {
    display: flex;
    align-items: center;
    gap: 16px;
}
.grow {
    flex: 1;
    min-width: 0;
}
</style>
