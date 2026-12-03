<script setup lang="ts">
// A connected list of FormSection rows (2 px apart, rounded ends)
</script>

<template>
    <div class="sections"><slot /></div>
</template>

<style scoped>
.sections {
    display: flex;
    flex-direction: column;
    gap: 2px;
}
</style>
