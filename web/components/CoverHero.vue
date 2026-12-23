<script setup lang="ts">
// The top of an album's page: its cover from edge to edge on a phone (under the status bar), a wide
// card on a computer, the name over it, round buttons at its top corners (`start`, `end` slots). The
// page then rises over its bottom edge with rounded corners. Scrolling, the picture lags a little
// behind. The thumbnail shows first; the full photo replaces it when the page gives one (`full`). No
// picture yet: the app's glyph (`icon`) on a plain tint.
import { ref, watch } from 'vue';
import Icon from './Icon.vue';
import type { IconName } from '../lib/icons';

const props = defineProps<{ name: string; line: string; cover: string | null; full?: string | null; icon: IconName }>();
const fullShown = ref('');
watch(
    () => props.full,
    async (src) => {
        if (!src || src === fullShown.value) return;
        const im = new Image();
        im.src = src;
        try {
            await im.decode();
            if (props.full === src) fullShown.value = src;
        } catch {
            // the thumbnail stays
        }
    },
    { immediate: true }
);
</script>

<template>
    <header class="hero" :class="{ bare: !cover }">
        <div class="frame">
            <img v-if="cover" class="pic" :src="cover" alt="" draggable="false" />
            <Icon v-else :name="icon" :size="56" class="none" />
            <Transition name="full"
                ><img v-if="fullShown" :key="fullShown" class="pic" :src="fullShown" alt="" draggable="false"
            /></Transition>
        </div>
        <div class="shade" aria-hidden="true" />
        <div class="corners"><slot name="start" /><span class="gap" /><slot name="end" /></div>
        <div class="words">
            <h1>{{ name }}</h1>
            <p>{{ line }}</p>
        </div>
    </header>
</template>

<style scoped>
.hero {
    position: relative;
    height: clamp(260px, 38vh, 420px);
    color: var(--on-stage);
    isolation: isolate;
}
.frame {
    position: absolute;
    z-index: -2;
    inset: 0;
    display: grid;
    place-items: center;
    border-radius: 28px;
    overflow: hidden;
    background: var(--sch);
}
.pic {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
}
.none {
    color: var(--on-sv);
}
/* No picture yet: a plain tint, its own text color */
.bare {
    color: var(--on-secc);
}
.bare .frame {
    background: var(--secc);
}
.bare .shade {
    display: none;
}
.bare .none {
    color: var(--on-secc);
}
.bare .words {
    text-shadow: none;
}
/* The name and the buttons stay readable on any picture */
.shade {
    position: absolute;
    z-index: -1;
    inset: 0;
    border-radius: 28px;
    background:
        linear-gradient(to top, rgb(0 0 0 / 0.66), transparent 62%),
        linear-gradient(rgb(0 0 0 / 0.28), transparent 96px);
}
.corners {
    display: flex;
    gap: 8px;
    padding: 12px;
}
.gap {
    flex: 1;
}
.corners :deep(.icon-btn) {
    width: 44px;
    height: 44px;
    border-radius: 22px;
    background: color-mix(in srgb, var(--stage) 58%, transparent);
    color: var(--on-stage);
}
.words {
    position: absolute;
    left: 24px;
    right: 24px;
    bottom: 24px;
    text-shadow: 0 1px 10px rgb(0 0 0 / 0.35);
}
h1 {
    display: -webkit-box;
    overflow: hidden;
    font-size: clamp(32px, 10.5vw, 48px);
    font-weight: 500;
    line-height: 1.1;
    letter-spacing: -0.02em;
    overflow-wrap: anywhere;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
}
p {
    margin: 6px 0 0;
    font-size: 15px;
    font-weight: 500;
}
.full-enter-active {
    transition: opacity 0.3s var(--ease);
}
.full-enter-from {
    opacity: 0;
}
@media (max-width: 760px) {
    /* From the very top of the screen, past the page's padding */
    .hero {
        height: clamp(300px, 46vh, 420px);
        margin: calc(-16px - env(safe-area-inset-top)) -16px 0;
    }
    /* The shell's bar is there all the same (offline, private mode): under it, not over it */
    :global(.main-col:has(> .topbar) .hero) {
        margin-top: -16px;
    }
    .frame,
    .shade {
        border-radius: 0;
    }
    .corners {
        padding-top: calc(12px + env(safe-area-inset-top));
    }
    .words {
        left: 20px;
        right: 20px;
        bottom: 46px;
    }
}
@supports (animation-timeline: scroll()) {
    @media (prefers-reduced-motion: no-preference) {
        .pic {
            animation: lag linear both;
            animation-timeline: scroll(root);
            animation-range: 0 420px;
        }
    }
}
@keyframes lag {
    to {
        translate: 0 84px;
    }
}
</style>
