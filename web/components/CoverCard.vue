<script setup lang="ts">
// One album in a wall of covers (CoverWall): its cover filling the card, its name and what it holds over
// the bottom; `shared` puts a small badge at the top, its words for a screen reader. No cover yet: the
// app's glyph (`icon`) instead. A link (`to`), or a button without one. `frameId` names the frame
// (`data-cover`), for an app that moves the cover to the album's page (Frames' lib/coverFlight.ts).
import { RouterLink, type RouteLocationRaw } from 'vue-router';
import Icon from './Icon.vue';
import type { IconName } from '../lib/icons';

defineProps<{
    name: string;
    line: string;
    cover: string | null;
    icon: IconName;
    shared?: string | null;
    large?: boolean;
    to?: RouteLocationRaw;
    frameId?: string | number;
}>();
</script>

<template>
    <component
        :is="to ? RouterLink : 'button'"
        :to="to"
        :type="to ? undefined : 'button'"
        class="album st"
        :class="{ large }"
    >
        <span class="frame" :data-cover="frameId">
            <img v-if="cover" :src="cover" alt="" :loading="large ? 'eager' : 'lazy'" draggable="false" />
            <Icon v-else :name="icon" :size="40" class="none" />
        </span>
        <span class="shade" :class="{ bare: !cover }" aria-hidden="true" />
        <span v-if="shared" class="shared"
            ><Icon name="group" :size="16" filled /><span class="sr-only">{{ shared }}</span></span
        >
        <span class="text" :class="{ bare: !cover }">
            <span class="name">{{ name }}</span>
            <span class="what ellipsis">{{ line }}</span>
        </span>
    </component>
</template>

<style scoped>
.album {
    position: relative;
    display: block;
    min-width: 0;
    padding: 0;
    border: none;
    border-radius: 28px;
    background: none;
    font: inherit;
    text-align: left;
    cursor: pointer;
    color: var(--on-stage);
    text-decoration: none;
    transition: scale 0.3s var(--ease-decel);
}
.album:active {
    scale: 0.98;
}
.frame {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    border-radius: 28px;
    overflow: hidden;
    background: var(--sch);
}
.frame img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
}
.none {
    color: var(--on-sv);
}
.shade {
    position: absolute;
    inset: 35% 0 0;
    border-radius: 0 0 28px 28px;
    background: linear-gradient(to top, rgb(0 0 0 / 0.7), transparent);
}
.shade.bare {
    display: none;
}
.shared {
    position: absolute;
    top: 12px;
    right: 12px;
    display: grid;
    place-items: center;
    width: 32px;
    height: 32px;
    border-radius: 16px;
    background: color-mix(in srgb, var(--stage) 55%, transparent);
    color: var(--on-stage);
}
.text {
    position: absolute;
    left: 16px;
    right: 16px;
    bottom: 14px;
    display: flex;
    flex-direction: column;
    gap: 2px;
}
.text.bare {
    color: var(--on-surface);
}
.name {
    display: -webkit-box;
    overflow: hidden;
    font-size: 20px;
    font-weight: 600;
    line-height: 1.15;
    overflow-wrap: anywhere;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
}
.large .name {
    font-size: 30px;
}
.what {
    font-size: 13px;
    font-weight: 500;
}
</style>
