<script setup lang="ts">
// Wraps content that appears and goes away (v-if inside): it folds open and shut in height
// instead of popping in. The slot's root element is the one that folds.
import { foldHooks } from '../lib/collapse';
</script>

<template>
    <Transition :css="false" @enter="foldHooks.onEnter" @leave="foldHooks.onLeave">
        <slot />
    </Transition>
</template>
