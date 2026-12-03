<script setup lang="ts">
// Wraps one element shown with v-if: it grows open (height and fade) when it appears and folds
// away when it goes, so what is below slides instead of jumping. For content that can not stay
// mounted while hidden (its data is null when off); otherwise M3Reveal. Reduced motion: instant.
const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

function run(el: Element, from: string, to: string, done: () => void, fadeIn: boolean) {
    const e = el as HTMLElement;
    if (reduced()) return done();
    e.style.overflow = 'hidden';
    e.style.height = from;
    e.style.opacity = fadeIn ? '0' : '1';
    void e.offsetHeight;
    e.style.transition = 'height 0.3s cubic-bezier(0.05, 0.7, 0.1, 1), opacity 0.22s cubic-bezier(0.2, 0, 0, 1)';
    e.style.height = to;
    e.style.opacity = fadeIn ? '1' : '0';
    const end = (ev: TransitionEvent) => {
        if (ev.target !== e || ev.propertyName !== 'height') return;
        e.removeEventListener('transitionend', end);
        done();
    };
    e.addEventListener('transitionend', end);
}
const onEnter = (el: Element, done: () => void) => run(el, '0px', `${(el as HTMLElement).scrollHeight}px`, done, true);
const onLeave = (el: Element, done: () => void) => run(el, `${(el as HTMLElement).offsetHeight}px`, '0px', done, false);
function clean(el: Element) {
    const e = el as HTMLElement;
    e.style.removeProperty('height');
    e.style.removeProperty('overflow');
    e.style.removeProperty('opacity');
    e.style.removeProperty('transition');
}
</script>

<template>
    <Transition :css="false" @enter="onEnter" @after-enter="clean" @leave="onLeave">
        <slot />
    </Transition>
</template>
