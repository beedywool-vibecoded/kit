<script setup lang="ts">
// A card whose content can be folded away: the whole header is the toggle (icon, title, the
// one-line summary when folded, chevron), the actions in the header do their own thing. Same
// motion as M3Expand (grid rows, no measuring). Open or closed is remembered per id.
import { computed, ref, useId, watch } from 'vue';
import Icon, { type IconName } from './Icon.vue';
import { loadOpen, saveOpen } from '../lib/cardState';

const props = defineProps<{
    id: string;
    icon: IconName;
    title: string;
    // Shown after the title while folded, e.g. "24 events"
    summary?: string;
    // Something needs the viewer here (a photo to take, rules to read): opens without being remembered
    attention?: boolean;
    // Starts folded until the viewer opens it (long sections of a settings page)
    folded?: boolean;
}>();

const open = ref(loadOpen(props.id, undefined, !props.folded));
watch(
    () => props.attention,
    (v) => {
        if (v) open.value = true;
    },
    { immediate: true }
);

const uid = useId();
const bodyId = `cc-body-${uid}`;
const titleId = `cc-title-${uid}`;
const sumId = `cc-sum-${uid}`;

// Once open, the content may overflow (menus, tooltips); it is clipped only while it moves
const settled = ref(open.value);
let timer: ReturnType<typeof setTimeout> | undefined;
watch(open, () => {
    settled.value = false;
    clearTimeout(timer);
    // transitionend does not come with reduced motion or in a hidden tab
    timer = setTimeout(() => (settled.value = open.value), reduced() ? 0 : 420);
});
const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
function onEnd(e: TransitionEvent) {
    if (e.target === e.currentTarget && e.propertyName === 'grid-template-rows') settled.value = open.value;
}

function toggle() {
    open.value = !open.value;
    saveOpen(props.id, open.value, undefined, !props.folded);
}
function show() {
    if (!open.value) toggle();
}
defineExpose({ show });

const folded = computed(() => !open.value && !!props.summary);
</script>

<template>
    <section class="card ccard" :class="{ open, settled }">
        <div class="ccard-head">
            <button
                type="button"
                class="hit st"
                :aria-expanded="open"
                :aria-controls="bodyId"
                :aria-labelledby="titleId"
                :aria-describedby="folded ? sumId : undefined"
                @click="toggle"
            />
            <Icon :name="icon" class="lead" />
            <h2 :id="titleId" class="ttl ellipsis">{{ title }}</h2>
            <span v-if="summary" :id="sumId" class="sum muted ellipsis" :aria-hidden="!folded">· {{ summary }}</span>
            <span v-else class="fill" />
            <span v-if="$slots.actions" class="acts"><slot name="actions" /></span>
            <Icon name="chevron" :size="22" class="chev" />
        </div>
        <div :id="bodyId" class="ccard-body" :inert="!open" @transitionend="onEnd">
            <div class="ccard-inner">
                <div class="ccard-content"><slot /></div>
            </div>
        </div>
        <!-- Dialogs: outside the folded part, which is inert while closed -->
        <slot name="outside" />
    </section>
</template>

<style scoped>
.ccard {
    display: flex;
    flex-direction: column;
    padding: 0;
}
/* Same metrics as .card + .card-head: 20 px above a 40 px row, 12 px down to the content */
.ccard-head {
    position: relative;
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px 12px;
    min-height: 72px;
    /* room for the chevron, which stays on the first line when the actions wrap */
    padding: 16px 52px 16px 22px;
    border-radius: 28px;
    transition: border-radius 0.3s var(--ease);
}
.ccard.open > .ccard-head {
    border-radius: 28px 28px 12px 12px;
}
.hit {
    position: absolute;
    inset: 0;
    z-index: 0;
    width: 100%;
    border: none;
    border-radius: inherit;
    background: transparent;
    color: inherit;
    cursor: pointer;
    font: inherit;
}
.hit:focus-visible {
    outline-offset: -3px;
}
.ccard-head > :not(.hit) {
    position: relative;
    pointer-events: none;
}
/* Phone: a folded card gives its whole header to the title and the summary; the actions come back
   when it opens */
@media (max-width: 600px) {
    .ccard:not(.open) .ccard-head > .acts {
        display: none;
    }
}
.ccard-head > .acts {
    z-index: 1;
    display: inline-flex;
    align-items: center;
    gap: 8px;
    flex: none;
    pointer-events: auto;
}
.lead {
    flex: none;
}
.ttl {
    flex: none;
    max-width: 100%;
    font-size: 20px;
    line-height: 40px;
}
/* The summary fills the rest of the first line and is cut, it never pushes the actions */
.sum {
    flex: 1 1 0;
    min-width: 0;
    font-size: 14px;
    opacity: 0;
    transition: opacity 0.2s var(--ease);
}
.ccard:not(.open) .sum {
    opacity: 1;
}
.ccard.open .sum {
    visibility: hidden;
    transition:
        opacity 0.15s var(--ease),
        visibility 0s linear 0.15s;
}
.fill {
    flex: 1 1 0;
}
.chev {
    position: absolute !important;
    top: 25px;
    right: 18px;
    color: var(--on-sv);
    transition: rotate 0.3s var(--ease);
}
.ccard.open .chev {
    rotate: 180deg;
}
/* Animates to the content height without measuring it */
.ccard-body {
    display: grid;
    grid-template-rows: 0fr;
    transition: grid-template-rows 0.32s var(--ease);
}
.ccard.open > .ccard-body {
    grid-template-rows: 1fr;
}
.ccard-inner {
    overflow: hidden;
    min-height: 0;
    min-width: 0;
}
.ccard.open.settled > .ccard-body > .ccard-inner {
    overflow: visible;
}
.ccard-content {
    padding: 0 22px 20px;
    opacity: 0;
    transition: opacity 0.2s var(--ease);
}
.ccard.open .ccard-content {
    opacity: 1;
    transition: opacity 0.3s var(--ease) 0.05s;
}
@media (prefers-reduced-motion: reduce) {
    .ccard-head,
    .hit,
    .sum,
    .chev,
    .ccard-body,
    .ccard-content {
        transition: none !important;
    }
}
</style>
