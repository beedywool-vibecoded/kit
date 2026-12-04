<script setup lang="ts">
// The demo's Storage tab, as an app passes one: a component of its own holding its cards (the kit's
// StorageCard for Drive, Telegram and Nextcloud: connections live here, never in Admin).
import Icon from '@beedywool/kit/components/Icon.vue';
import StorageCard from '@beedywool/kit/components/StorageCard.vue';
</script>

<template>
    <div class="cols">
        <div class="col">
            <section class="card">
                <div class="card-head">
                    <Icon name="storage" />
                    <h2>Connections</h2>
                </div>
                <StorageCard />
            </section>
        </div>
        <div class="col" />
    </div>
</template>

<style scoped>
.cols {
    display: flex;
    gap: 16px;
    align-items: flex-start;
}
.col {
    flex: 1 1 0;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 16px;
}
@media (max-width: 900px) {
    .cols {
        flex-direction: column;
        align-items: stretch;
    }
}
</style>
